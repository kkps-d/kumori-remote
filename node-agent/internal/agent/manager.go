package agent

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"sync"
	"time"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
)

type State struct {
	Lobbies             map[string]Lobby        `json:"lobbies,omitempty"`
	StreamerCredentials map[string]Registration `json:"streamerCredentials"`
	StateID             string                  `json:"stateId"`
	Users               map[string]User         `json:"users"`
	Version             int                     `json:"version"`
	NodeID              string                  `json:"nodeId"`
	Workloads           map[string]Workload     `json:"workloads"`
	Commands            map[string]Result       `json:"commands"`
}
type Persistence interface {
	Load() (State, error)
	Save(State) error
}
type Manager struct {
	lobbyMu              sync.Mutex
	lobbyReady           map[string]bool
	lobbyAttempts        map[string]time.Time
	asyncRuntime         bool
	runtimeJobs          map[string]bool
	runtimeWorkers       sync.WaitGroup
	preparationWorkers   sync.WaitGroup
	preparations         map[string]*preparation
	catalogMu            sync.Mutex
	catalogEntries       []Entry
	catalogStatus        protocol.CatalogStatus
	changes              chan struct{}
	reconcileRequested   chan struct{}
	upstream             UpstreamStatus
	admissionMu          sync.Mutex
	connectionID         string
	connectionGeneration uint64
	mu                   sync.Mutex
	config               Config
	runtime              Runtime
	catalog              Catalog
	monitor              Monitor
	store                Persistence
	state                State
	inventory            Check
	observed             time.Time
	report               Report
	catalogError         string
	storageError         string
}

func NewManager(c Config, r Runtime, cat Catalog, monitor Monitor, store Persistence) (*Manager, error) {
	s, err := store.Load()
	if err != nil {
		return nil, err
	}
	originalVersion := s.Version
	if s.Version == 0 {
		s = State{Version: 2, NodeID: c.NodeID, Users: map[string]User{}, Workloads: map[string]Workload{}, Commands: map[string]Result{}}
	}
	if (s.Version != 1 && s.Version != 2 && s.Version != 3 && s.Version != 4 && s.Version != 5) || s.NodeID != c.NodeID || s.Workloads == nil || s.Commands == nil {
		return nil, fmt.Errorf("state version or node identity does not match configuration")
	}
	for id, w := range s.Workloads {
		if !ValidID(id) || id != w.ID || !ValidID(w.UserID) || ValidateEntry(w.Entry) != nil {
			return nil, fmt.Errorf("invalid persisted workload %q", id)
		}
		if w.Display != nil {
			if err := w.Display.Validate(); err != nil {
				return nil, fmt.Errorf("invalid persisted display for workload %s: %w", id, err)
			}
		}
		switch w.State {
		case "preparing", "starting", "running", "stopping", "stopped", "failed":
		default:
			return nil, fmt.Errorf("invalid persisted workload state")
		}
	}
	if s.Version == 1 {
		s.Users = map[string]User{}
		for _, w := range s.Workloads {
			user, exists := s.Users[w.UserID]
			if !exists || w.Created.Before(user.Created) {
				created := w.Created
				if created.IsZero() {
					created = time.Now().UTC()
				}
				s.Users[w.UserID] = User{ID: w.UserID, DisplayName: w.UserID, Created: created, Updated: created}
			}
		}
		s.Version = 2
	}
	if s.Users == nil {
		return nil, fmt.Errorf("user registry is missing from persisted state")
	}
	for id, user := range s.Users {
		name, nameErr := displayName(user.DisplayName)
		if !ValidID(id) || id != user.ID || nameErr != nil || name != user.DisplayName {
			return nil, fmt.Errorf("invalid persisted user %q", id)
		}
	}
	for _, w := range s.Workloads {
		if _, ok := s.Users[w.UserID]; !ok {
			return nil, fmt.Errorf("workload %s refers to an unknown user", w.ID)
		}
	}
	if s.Version < 3 {
		if s.StateID == "" {
			s.StateID, err = protocol.NewID()
			if err != nil {
				return nil, fmt.Errorf("generate state identity: %w", err)
			}
		}
		if err := migrateCommands(&s); err != nil {
			return nil, err
		}
		s.Version = 3
	}
	if !protocol.ValidID(s.StateID) {
		return nil, fmt.Errorf("invalid state identity")
	}
	if err := validateCommandHistory(s); err != nil {
		return nil, err
	}
	if s.StreamerCredentials == nil {
		s.StreamerCredentials = map[string]Registration{}
	}
	for id, credential := range s.StreamerCredentials {
		token := credential.Token
		decoded, err := hex.DecodeString(token)
		if err != nil || len(decoded) != 32 || token != strings.ToLower(token) || s.Workloads[id].ID != id || strings.ContainsAny(credential.URL, "\r\n") {
			return nil, fmt.Errorf("invalid private streamer credential record")
		}
	}
	prunedCredentials := false
	for id := range s.StreamerCredentials {
		if s.Workloads[id].Terminal() {
			delete(s.StreamerCredentials, id)
			prunedCredentials = true
		}
	}
	if s.Version < 4 {
		s.Version = 4
	}
	if err := validateLobbies(s); err != nil {
		return nil, err
	}
	if originalVersion != s.Version || prunedCredentials {
		if err := store.Save(s); err != nil {
			return nil, fmt.Errorf("could not initialize node state: %w", err)
		}
	}

	return &Manager{
		lobbyReady: map[string]bool{}, runtimeJobs: map[string]bool{}, preparations: map[string]*preparation{}, config: c, runtime: r, catalog: cat, monitor: monitor, store: store, state: s,
		inventory: Check{Reason: "initial reconciliation pending"},
		changes:   make(chan struct{}, 1), reconcileRequested: make(chan struct{}, 1),
		upstream: UpstreamStatus{State: "disabled", ChangedAt: time.Now().UTC()},
	}, nil
}
func clone[T any](v T) T {
	data, _ := json.Marshal(v)
	var result T
	_ = json.Unmarshal(data, &result)
	return result
}
func (m *Manager) change(fn func(*State) error) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.storageError != "" {
		return errors.New(m.storageError)
	}
	next := clone(m.state)
	if err := fn(&next); err != nil {
		return err
	}
	if err := m.store.Save(next); err != nil {
		m.storageError = "could not persist workload state; restart after fixing storage: " + err.Error()
		return errors.New(m.storageError)
	}
	m.state = next
	m.notify()
	return nil
}
func (m *Manager) Snapshot() Snapshot {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.snapshotLocked()
}
func (m *Manager) snapshotLocked() Snapshot {
	workloads := make([]Workload, 0, len(m.state.Workloads))
	for _, w := range m.state.Workloads {
		workloads = append(workloads, w)
	}
	sort.Slice(workloads, func(i, j int) bool { return workloads[i].Created.Before(workloads[j].Created) })
	check := m.inventoryCheckLocked()
	return clone(Snapshot{StateID: m.state.StateID, Upstream: m.upstream, Users: userList(m.state.Users), NodeID: m.config.NodeID, Observed: m.observed, Inventory: check, CatalogError: m.catalogError, Workloads: workloads, Report: m.report})
}
func (m *Manager) inventoryCheckLocked() Check {
	check := m.inventory
	if m.storageError != "" {
		check = Check{Reason: m.storageError}
	}
	if time.Since(m.observed) > 3*time.Duration(m.config.ReconcileSeconds)*time.Second && check.Ready {
		check = Check{Reason: "container inventory report is stale"}
	}
	return check
}
func (m *Manager) ListCatalog(ctx context.Context) ([]Entry, error) {
	m.catalogMu.Lock()
	defer m.catalogMu.Unlock()
	entries, err := m.catalog.List(ctx)
	var revision string
	if err == nil {
		revision, err = CatalogRevision(entries)
	}
	if err == nil && m.config.RegistryHost != "" {
		for _, entry := range entries {
			if validation := protocol.ValidateImage(entry.Definition.Image, m.config.RegistryHost); validation != nil {
				err = validation
				break
			}
		}
	}
	entries = clone(entries)
	m.mu.Lock()
	if err != nil {
		m.catalogError = err.Error()
		m.catalogStatus.Available = false
		m.catalogStatus.Reason = "catalog refresh failed; check local catalog status"
	} else {
		m.catalogError = ""
		m.catalogEntries = clone(entries)
		now := time.Now().UTC()
		m.catalogStatus = protocol.CatalogStatus{Available: true, Revision: revision, ObservedAt: &now}
	}
	m.notify()
	m.mu.Unlock()
	return entries, err
}
func (m *Manager) current(id string) Workload {
	m.mu.Lock()
	defer m.mu.Unlock()
	return clone(m.state.Workloads[id])
}
func (m *Manager) update(id string, fn func(*Workload)) error {
	return m.change(func(s *State) error {
		w := s.Workloads[id]
		fn(&w)
		w.Updated = time.Now().UTC()
		s.Workloads[id] = w
		if w.Terminal() {
			delete(s.StreamerCredentials, id)
		}
		return nil
	})
}
func (m *Manager) fail(id, reason string, err error) {
	_ = m.update(id, func(w *Workload) {
		if w.State == "stopping" || w.Terminal() {
			return
		}
		w.State = "stopping"
		w.Failure = true
		w.Reason = reason
		if err != nil {
			w.Diagnostic = err.Error()
		}
	})
}
func (m *Manager) Run(ctx context.Context) {
	m.mu.Lock()
	m.asyncRuntime = true
	m.mu.Unlock()
	defer m.runtimeWorkers.Wait()

	defer m.preparationWorkers.Wait()
	ticker := time.NewTicker(time.Duration(m.config.ReconcileSeconds) * time.Second)
	defer ticker.Stop()
	sampleDone := make(chan struct{})
	go func() { defer close(sampleDone); m.sampleLoop(ctx) }()
	defer func() { <-sampleDone }()
	lobbiesDone := make(chan struct{})
	go func() { defer close(lobbiesDone); m.lobbyLoop(ctx) }()
	defer func() { <-lobbiesDone }()
	m.Reconcile(ctx)
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			m.Reconcile(ctx)
		case <-m.reconcileRequested:
			m.Reconcile(ctx)
		}
	}
}
func (m *Manager) sampleLoop(ctx context.Context) {
	ticker := time.NewTicker(time.Duration(m.config.MonitorSeconds) * time.Second)
	defer ticker.Stop()
	for {
		report := m.monitor.Sample(ctx)
		report.SampleIntervalSeconds = m.config.MonitorSeconds
		m.mu.Lock()
		m.report = report
		m.notify()
		m.mu.Unlock()
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
func (m *Manager) Reconcile(ctx context.Context) {
	inventoryStarted := time.Now()
	containers, err := m.runtime.Inventory(ctx)
	check := Check{Ready: err == nil}
	if err != nil {
		check.Reason = err.Error()
	}
	snapshot := m.Snapshot()
	owned := map[string]Container{}
	conflicts := map[string]bool{}
	lateCleanup := map[string]Workload{}
	blockedCleanup := map[string]bool{}
	for _, c := range containers {
		w := m.current(c.WorkloadID)
		if w.Terminal() && w.Updated.After(inventoryStarted) {
			continue
		}
		ownershipMatches := w.ID != "" && w.UserID == c.UserID && w.Entry.Definition.ID == c.SoftwareID && w.Entry.Definition.Version == c.Version
		if !ownershipMatches || w.Terminal() {
			conflicts[c.WorkloadID] = true
			// A timed-out or interrupted docker create can finish in dockerd after
			// Remove already marked the workload terminal. Reap matching never-started
			// containers or stopped helpers while keeping inventory blocked until clear.
			if ownershipMatches && w.Terminal() && w.CreateAttempted && !c.Running && (c.Auxiliary || c.ExitCode == -1) {
				lateCleanup[w.ID] = w
			} else {
				blockedCleanup[c.WorkloadID] = true
			}
		}
		if c.Auxiliary {
			continue
		}
		if _, ok := owned[c.WorkloadID]; ok {
			conflicts[c.WorkloadID] = true
		}
		owned[c.WorkloadID] = c
	}
	if len(conflicts) > 0 {
		check = Check{Reason: protocol.InventoryOwnershipConflictReason}
	}
	m.mu.Lock()
	m.inventory = check
	m.observed = time.Now().UTC()
	m.notify()
	storageFailed := m.storageError != ""
	m.mu.Unlock()
	if err != nil || storageFailed {
		return
	}
	for _, prior := range snapshot.Workloads {
		if ctx.Err() != nil {
			return
		}
		if prior.Terminal() {
			if w, ok := lateCleanup[prior.ID]; ok && !blockedCleanup[prior.ID] {
				m.runWorkloadJob(w.ID, func() {
					if _, err := m.runtime.Remove(ctx, w); err == nil {
						select {
						case m.reconcileRequested <- struct{}{}:
						default:
						}
					}
				})
			}
			continue
		}
		w := m.current(prior.ID)
		if w.Terminal() || conflicts[w.ID] {
			continue
		}
		c, exists := owned[w.ID]
		m.runWorkloadJob(w.ID, func() {
			m.reconcileWorkload(ctx, w, c, exists)
		})
	}
}

func (m *Manager) runWorkloadJob(workloadID string, fn func()) {
	m.mu.Lock()
	async := m.asyncRuntime
	if async && m.runtimeJobs[workloadID] {
		m.mu.Unlock()
		return
	}
	if async {
		m.runtimeJobs[workloadID] = true
		m.runtimeWorkers.Add(1)
	}
	m.mu.Unlock()
	if !async {
		fn()
		return
	}
	go func() {
		defer m.runtimeWorkers.Done()
		defer func() {
			m.mu.Lock()
			delete(m.runtimeJobs, workloadID)
			m.mu.Unlock()
		}()
		fn()
	}()
}

// Runtime work is serialized per workload while production inventory polling stays independent.
func (m *Manager) reconcileWorkload(ctx context.Context, w Workload, c Container, exists bool) {
	if w.LobbyID != "" {
		m.lobbyMu.Lock()
		defer m.lobbyMu.Unlock()
		w = m.current(w.ID)
	}
	switch w.State {
	case "preparing":
		if !time.Now().Before(w.Deadline) {
			m.fail(w.ID, "preparationTimeout", fmt.Errorf("runtime preparation deadline exceeded"))
			m.mu.Lock()
			m.cancelPreparationsLocked()
			m.mu.Unlock()
			return
		}
		m.prepareImage(ctx, w)
	case "starting":
		if time.Now().After(w.Deadline) {
			m.fail(w.ID, "startupTimeout", fmt.Errorf("game did not become ready before startup deadline"))
			return
		}
		if !exists {
			if w.CreateAttempted {
				m.fail(w.ID, "containerMissing", fmt.Errorf("attempted container is missing"))
				return
			}
			image := w.ImageID
			var err error
			if image == "" {
				image, err = m.runtime.ResolveImage(ctx, w.Entry)
			}
			if err != nil {
				if ctx.Err() == nil {
					m.fail(w.ID, "launchPrerequisite", err)
				}
				return
			}
			if err := m.prepareStreamer(w.ID); err != nil {
				return
			}
			if err := m.update(w.ID, func(current *Workload) {
				if current.State == "starting" {
					current.ImageID = image
					current.CreateAttempted = true
				}
			}); err != nil {
				return
			}
			w = m.current(w.ID)
			if w.State != "starting" {
				return
			}
			if err := m.createWithStreamer(ctx, w); err != nil {
				if ctx.Err() == nil {
					m.fail(w.ID, "createFailed", err)
				}
				return
			}
			return
		}
		if !c.Running {
			// A previously started container must not be restarted after an early exit.
			if c.ExitCode != -1 {
				m.fail(w.ID, "startupExited", fmt.Errorf("container exited before readiness with code %d", c.ExitCode))
				return
			}
			if err := m.runtime.Start(ctx, w); err != nil && ctx.Err() == nil {
				m.fail(w.ID, "startFailed", err)
			}
			return
		}
		ready, err := m.runtime.Ready(ctx, w)
		if err != nil {
			_ = m.update(w.ID, func(current *Workload) { current.Diagnostic = err.Error() })
			return
		}
		if ready {
			_ = m.update(w.ID, func(current *Workload) {
				if current.State == "starting" {
					current.State = "running"
					current.AgentURL = c.AgentURL
					current.Diagnostic = ""
				}
			})
		}
	case "running":
		if !exists {
			m.fail(w.ID, "containerMissing", fmt.Errorf("running container is missing"))
			return
		}
		if !c.Running {
			if c.ExitCode == 0 {
				_ = m.update(w.ID, func(current *Workload) {
					if current.State == "running" {
						current.State = "stopping"
						current.Reason = "gameExited"
					}
				})
			} else {
				m.fail(w.ID, "gameCrashed", fmt.Errorf("container exited with code %d", c.ExitCode))
			}
			return
		}
	case "stopping":
		forced, err := m.runtime.Remove(ctx, w)
		if err != nil {
			if ctx.Err() == nil {
				_ = m.update(w.ID, func(current *Workload) {
					current.Diagnostic = err.Error()
					current.Forced = current.Forced || forced
				})
			}
			return
		}
		_ = m.update(w.ID, func(current *Workload) {
			current.State = "stopped"
			if current.Failure {
				current.State = "failed"
			}
			current.AgentURL = ""
			current.Forced = current.Forced || forced
			if !current.Failure {
				current.Diagnostic = ""
			}
		})
	}
}
