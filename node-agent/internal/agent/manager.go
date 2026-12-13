package agent

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"sort"
	"sync"
	"time"
)

type State struct {
	Users     map[string]User     `json:"users"`
	Version   int                 `json:"version"`
	NodeID    string              `json:"nodeId"`
	Workloads map[string]Workload `json:"workloads"`
	Commands  map[string]Result   `json:"commands"`
}
type Persistence interface {
	Load() (State, error)
	Save(State) error
}
type Manager struct {
	mu           sync.Mutex
	config       Config
	runtime      Runtime
	catalog      Catalog
	monitor      Monitor
	store        Persistence
	state        State
	inventory    Check
	observed     time.Time
	report       Report
	catalogError string
	storageError string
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
	if (s.Version != 1 && s.Version != 2) || s.NodeID != c.NodeID || s.Workloads == nil || s.Commands == nil {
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
		case "starting", "running", "stopping", "stopped", "failed":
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
	if originalVersion != 2 {
		if err := store.Save(s); err != nil {
			return nil, fmt.Errorf("could not initialize user registry: %w", err)
		}
	}
	return &Manager{config: c, runtime: r, catalog: cat, monitor: monitor, store: store, state: s, inventory: Check{Reason: "initial reconciliation pending"}}, nil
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
	return nil
}
func (m *Manager) Snapshot() Snapshot {
	m.mu.Lock()
	defer m.mu.Unlock()
	workloads := make([]Workload, 0, len(m.state.Workloads))
	for _, w := range m.state.Workloads {
		workloads = append(workloads, w)
	}
	sort.Slice(workloads, func(i, j int) bool { return workloads[i].Created.Before(workloads[j].Created) })
	check := m.inventory
	if m.storageError != "" {
		check = Check{Reason: m.storageError}
	}
	if time.Since(m.observed) > 3*time.Duration(m.config.ReconcileSeconds)*time.Second && check.Ready {
		check = Check{Reason: "container inventory report is stale"}
	}
	return clone(Snapshot{Users: userList(m.state.Users), NodeID: m.config.NodeID, Observed: m.observed, Inventory: check, CatalogError: m.catalogError, Workloads: workloads, Report: m.report})
}
func (m *Manager) ListCatalog(ctx context.Context) ([]Entry, error) {
	entries, err := m.catalog.List(ctx)
	m.mu.Lock()
	if err != nil {
		m.catalogError = err.Error()
	} else {
		m.catalogError = ""
	}
	m.mu.Unlock()
	return entries, err
}
func sameCommand(a, b Command) bool {
	a.Expires = time.Time{}
	b.Expires = time.Time{}
	return reflect.DeepEqual(a, b)
}
func (m *Manager) previous(op string, c Command) (Result, bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	r, ok := m.state.Commands[c.ID]
	if ok && (r.Operation != op || !sameCommand(r.Command, c)) {
		return clone(r), true, fmt.Errorf("command ID already used for a different operation")
	}
	return clone(r), ok, nil
}
func validateCommand(c Command) error {
	if !ValidID(c.ID) || !ValidID(c.WorkloadID) {
		return fmt.Errorf("commandId and workloadId must be stable identifiers")
	}
	if c.Expires.IsZero() || time.Now().After(c.Expires) || time.Until(c.Expires) > 10*time.Minute {
		return fmt.Errorf("command expired or validity exceeds ten minutes")
	}
	return nil
}
func (m *Manager) Play(ctx context.Context, c Command) (Result, error) {
	c = clone(c)
	if r, ok, err := m.previous("play", c); ok {
		return r, err
	}
	if err := validateCommand(c); err != nil {
		return Result{}, err
	}
	if err := c.Display.Validate(); err != nil {
		return Result{}, err
	}
	if !ValidID(c.UserID) || !ValidID(c.SoftwareID) {
		return Result{}, fmt.Errorf("userId and softwareId are required identifiers")
	}
	snapshot := m.Snapshot()
	if !snapshot.Inventory.Ready {
		return Result{}, fmt.Errorf("node unavailable: %s", snapshot.Inventory.Reason)
	}
	entries, err := m.ListCatalog(ctx)
	if err != nil {
		return Result{}, err
	}
	var entry Entry
	found := false
	for _, e := range entries {
		if e.Definition.ID == c.SoftwareID {
			entry = e
			found = true
			break
		}
	}
	if !found {
		return Result{}, fmt.Errorf("software is not active in the catalog")
	}
	if c.SoftwareVersion != "" && c.SoftwareVersion != entry.Definition.Version {
		return Result{}, fmt.Errorf("active software version changed; refresh the catalog before launching")
	}
	display, err := ResolveDisplay(entry.Definition.Launch, c.Display)
	if err != nil {
		return Result{}, err
	}
	result := Result{Command: c, Operation: "play", WorkloadID: c.WorkloadID}
	err = m.change(func(s *State) error {
		if previous, ok := s.Commands[c.ID]; ok {
			if previous.Operation != "play" || !sameCommand(previous.Command, c) {
				return fmt.Errorf("command ID conflict")
			}
			result = previous
			return nil
		}
		if _, ok := s.Workloads[c.WorkloadID]; ok {
			return fmt.Errorf("workload ID has already been used")
		}
		if !m.inventory.Ready || time.Since(m.observed) > 3*time.Duration(m.config.ReconcileSeconds)*time.Second {
			return fmt.Errorf("node inventory is unavailable or stale")
		}
		for _, w := range s.Workloads {
			if w.UserID == c.UserID && w.Entry.Definition.ID == c.SoftwareID && !w.Terminal() {
				result.WorkloadID = w.ID
				s.Commands[c.ID] = result
				return nil
			}
		}
		now := time.Now().UTC()
		// Keep existing CLI Play behavior: its first launch registers a new ID.
		if user, exists := s.Users[c.UserID]; exists {
			if user.Archived {
				return fmt.Errorf("user ID is archived; restore it before launching")
			}
		} else {
			s.Users[c.UserID] = User{ID: c.UserID, DisplayName: c.UserID, Created: now, Updated: now}
		}
		s.Workloads[c.WorkloadID] = Workload{Display: &display, ID: c.WorkloadID, UserID: c.UserID, Entry: entry, State: "starting", Created: now, Updated: now, Deadline: now.Add(m.config.StartupTimeout())}
		s.Commands[c.ID] = result
		return nil
	})
	return clone(result), err
}
func (m *Manager) Stop(_ context.Context, c Command) (Result, error) {
	if r, ok, err := m.previous("stop", c); ok {
		return r, err
	}
	if c.Display != nil {
		return Result{}, fmt.Errorf("display overrides are only supported for play")
	}
	if err := validateCommand(c); err != nil {
		return Result{}, err
	}
	result := Result{Command: c, Operation: "stop", WorkloadID: c.WorkloadID}
	err := m.change(func(s *State) error {
		if previous, ok := s.Commands[c.ID]; ok {
			if previous.Operation != "stop" || !sameCommand(previous.Command, c) {
				return fmt.Errorf("command ID conflict")
			}
			result = previous
			return nil
		}
		w, ok := s.Workloads[c.WorkloadID]
		if !ok {
			return fmt.Errorf("unknown workload")
		}
		if !w.Terminal() && w.State != "stopping" {
			w.State = "stopping"
			w.Reason = "userStopped"
			w.Failure = false
			w.Updated = time.Now().UTC()
			s.Workloads[w.ID] = w
		}
		s.Commands[c.ID] = result
		return nil
	})
	return result, err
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
	ticker := time.NewTicker(time.Duration(m.config.ReconcileSeconds) * time.Second)
	defer ticker.Stop()
	sampleDone := make(chan struct{})
	go func() { defer close(sampleDone); m.sampleLoop(ctx) }()
	defer func() { <-sampleDone }()
	m.Reconcile(ctx)
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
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
		m.mu.Unlock()
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
func (m *Manager) Reconcile(ctx context.Context) {
	containers, err := m.runtime.Inventory(ctx)
	check := Check{Ready: err == nil}
	if err != nil {
		check.Reason = err.Error()
	}
	snapshot := m.Snapshot()
	owned := map[string]Container{}
	conflicts := map[string]bool{}
	for _, c := range containers {
		w := m.current(c.WorkloadID)
		if w.ID == "" || w.Terminal() || w.UserID != c.UserID || w.Entry.Definition.ID != c.SoftwareID || w.Entry.Definition.Version != c.Version {
			conflicts[c.WorkloadID] = true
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
		check = Check{Reason: "conflicting or unrecognized owned containers require operator resolution"}
	}
	m.mu.Lock()
	m.inventory = check
	m.observed = time.Now().UTC()
	storageFailed := m.storageError != ""
	m.mu.Unlock()
	if err != nil || storageFailed {
		return
	}
	for _, prior := range snapshot.Workloads {
		if ctx.Err() != nil {
			return
		}
		w := m.current(prior.ID)
		if w.Terminal() || conflicts[w.ID] {
			continue
		}
		c, exists := owned[w.ID]
		switch w.State {
		case "starting":
			if time.Now().After(w.Deadline) {
				m.fail(w.ID, "startupTimeout", fmt.Errorf("game did not become ready before startup deadline"))
				continue
			}
			if !exists {
				if w.CreateAttempted {
					m.fail(w.ID, "containerMissing", fmt.Errorf("attempted container is missing"))
					continue
				}
				image, err := m.runtime.ResolveImage(ctx, w.Entry)
				if err != nil {
					if ctx.Err() == nil {
						m.fail(w.ID, "launchPrerequisite", err)
					}
					continue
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
					continue
				}
				if err := m.runtime.Create(ctx, w); err != nil {
					if ctx.Err() == nil {
						m.fail(w.ID, "createFailed", err)
					}
					continue
				}
				continue
			}
			if !c.Running {
				// A previously started container must not be restarted after an early exit.
				if c.ExitCode != -1 {
					m.fail(w.ID, "startupExited", fmt.Errorf("container exited before readiness with code %d", c.ExitCode))
					continue
				}
				if err := m.runtime.Start(ctx, w); err != nil && ctx.Err() == nil {
					m.fail(w.ID, "startFailed", err)
				}
				continue
			}
			ready, err := m.runtime.Ready(ctx, w)
			if err != nil {
				_ = m.update(w.ID, func(current *Workload) { current.Diagnostic = err.Error() })
				continue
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
				continue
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
				continue
			}
		case "stopping":
			forced, err := m.runtime.Remove(ctx, w)
			if err != nil {
				if ctx.Err() == nil {
					_ = m.update(w.ID, func(current *Workload) { current.Diagnostic = err.Error() })
				}
				continue
			}
			_ = m.update(w.ID, func(current *Workload) {
				current.State = "stopped"
				if current.Failure {
					current.State = "failed"
				}
				current.AgentURL = ""
				current.Forced = forced
				if !current.Failure {
					current.Diagnostic = ""
				}
			})
		}
	}
}
