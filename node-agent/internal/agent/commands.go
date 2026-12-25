package agent

import (
	"context"
	"fmt"
	"reflect"
	"time"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
)

// CommandError carries a stable outcome while keeping ordinary CLI errors useful.
type CommandError struct {
	Outcome protocol.Outcome
	Code    protocol.Code
	Message string
}

func (e *CommandError) Error() string { return e.Message }
func resultError(r Result) error {
	if r.Outcome == protocol.Accepted {
		return nil
	}
	return &CommandError{Outcome: r.Outcome, Code: r.Code, Message: r.Message}
}
func sameCommand(a, b Command) bool {
	a.Expires = time.Time{}
	b.Expires = time.Time{}
	return reflect.DeepEqual(a, b)
}
func rejected(op string, c Command, code protocol.Code, message string) Result {
	return Result{Command: c, Operation: op, Outcome: protocol.Rejected, Code: code, Message: message}
}
func unavailable(op string, c Command) Result {
	return Result{Command: c, Operation: op, Outcome: protocol.Unavailable, Code: protocol.PersistenceFailed, Message: "node state persistence is unavailable; repair storage and restart"}
}
func prior(s State, op string, c Command) (Result, bool) {
	r, ok := s.Commands[c.ID]
	if ok && (r.Operation != op || !sameCommand(r.Command, c)) {
		return rejected(op, c, protocol.CommandConflict, "command ID already used for a different operation or payload"), true
	}
	return clone(r), ok
}
func validateCommand(c Command) (protocol.Code, string) {
	if !ValidID(c.ID) || !ValidID(c.WorkloadID) {
		return protocol.InvalidCommand, "commandId and workloadId must be stable identifiers"
	}
	now := time.Now()
	if c.Expires.IsZero() || !now.Before(c.Expires) || c.Expires.Sub(now) > protocol.MaxCommandValidity {
		return protocol.CommandExpired, "command expired or validity exceeds ten minutes"
	}
	return "", ""
}
func (m *Manager) Play(ctx context.Context, c Command) (Result, error) {
	return m.admit(ctx, "play", c, 0)
}
func (m *Manager) Stop(ctx context.Context, c Command) (Result, error) {
	return m.admit(ctx, "stop", c, 0)
}

// Serial admission also makes a queued lookup a barrier. Catalog IO is outside
// mu so replacing a connection can fence a command while that fetch is blocked.
func (m *Manager) admit(ctx context.Context, op string, c Command, generation uint64) (Result, error) {
	m.admissionMu.Lock()
	defer m.admissionMu.Unlock()
	c = clone(c)
	m.mu.Lock()
	if err := m.checkFence(generation); err != nil {
		m.mu.Unlock()
		return Result{}, err
	}
	if r, ok := prior(m.state, op, c); ok {
		m.mu.Unlock()
		return r, resultError(r)
	}
	if m.storageError != "" {
		m.mu.Unlock()
		r := unavailable(op, c)
		return r, resultError(r)
	}
	m.mu.Unlock()
	var entry Entry
	var display DisplaySettings
	var preparedImage string
	code, message := validateCommand(c)
	if code == "" && op == "play" {
		entry, display, code, message = m.preparePlay(ctx, c)
		if code == "" {
			if source, ok := m.runtime.(ImageSource); ok {
				if err := source.CheckImage(ctx, entry); err != nil {
					code, message = protocol.RegistryUnavailable, "Registry unavailable"
					if failure, ok := err.(*CommandError); ok {
						code, message = failure.Code, failure.Message
					}
				} else {
					preparedImage, _ = m.runtime.ResolveImage(ctx, entry)
				}
			}
		}
	}

	// Legacy local Stop callers supplied user/software metadata. Preserve that
	// API; the wire adapter rejects those fields before they reach admission.
	if code == "" && op == "stop" && (c.Display != nil || c.CatalogRevision != "") {
		code, message = protocol.InvalidCommand, "display overrides and catalog revision are only supported for play"
	}
	if err := ctx.Err(); err != nil {
		return Result{}, err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.checkFence(generation); err != nil {
		return Result{}, err
	}
	if r, ok := prior(m.state, op, c); ok {
		return r, resultError(r)
	}
	if m.storageError != "" {
		r := unavailable(op, c)
		return r, resultError(r)
	}
	// A command that expires during IO has not been accepted yet.
	if code == "" {
		code, message = validateCommand(c)
	}
	next := clone(m.state)
	result := rejected(op, c, code, message)
	if code == "" {
		if op == "play" {
			result = m.acceptPlay(&next, c, entry, display, preparedImage, generation != 0)
		} else {
			result = acceptStop(&next, c)
		}
	}
	// Invalid IDs cannot be addressed safely in the ledger. Malformed wire
	// envelopes never reach here; local callers retain a useful validation error.
	if !ValidID(c.ID) {
		return clone(result), resultError(result)
	}
	next.Commands[c.ID] = result
	if err := m.store.Save(next); err != nil {
		m.storageError = "could not persist workload state; restart after fixing storage: " + err.Error()
		r := unavailable(op, c)
		return r, resultError(r)
	}
	m.state = next
	m.cancelPreparationsLocked()
	m.notify()
	return clone(result), resultError(result)
}
func (m *Manager) preparePlay(ctx context.Context, c Command) (Entry, DisplaySettings, protocol.Code, string) {
	fail := func(code protocol.Code, message string) (Entry, DisplaySettings, protocol.Code, string) {
		return Entry{}, DisplaySettings{}, code, message
	}
	if !ValidID(c.UserID) || !ValidID(c.SoftwareID) || c.SoftwareVersion != "" && !ValidID(c.SoftwareVersion) {
		return fail(protocol.InvalidCommand, "userId and softwareId are required identifiers; version must be valid")
	}
	if err := c.Display.Validate(); err != nil {
		return fail(protocol.InvalidDisplay, err.Error())
	}
	if !m.Snapshot().Inventory.Ready {
		return fail(protocol.NodeUnavailable, "node inventory is unavailable or stale; check local status")
	}
	entries, err := m.ListCatalog(ctx)
	if err != nil {
		return fail(protocol.CatalogUnavailable, "catalog unavailable; check local catalog status")
	}
	revision, err := CatalogRevision(entries)
	if err != nil {
		return fail(protocol.CatalogUnavailable, "catalog validation failed")
	}
	if c.CatalogRevision != "" && c.CatalogRevision != revision {
		return fail(protocol.CatalogChanged, "catalog changed; refresh before launching")
	}
	for _, entry := range entries {
		if entry.Definition.ID != c.SoftwareID {
			continue
		}
		if c.SoftwareVersion != "" && c.SoftwareVersion != entry.Definition.Version {
			return fail(protocol.CatalogChanged, "active software version changed; refresh the catalog before launching")
		}
		display, err := ResolveDisplay(entry.Definition.Launch, c.Display)
		if err != nil {
			return fail(protocol.InvalidDisplay, err.Error())
		}
		return entry, display, "", ""
	}
	return fail(protocol.SoftwareUnavailable, "software is not active in the catalog")
}
func (m *Manager) acceptPlay(s *State, c Command, entry Entry, display DisplaySettings, preparedImage string, remote bool) Result {
	reject := func(code protocol.Code, msg string) Result { return rejected("play", c, code, msg) }
	if _, ok := s.Workloads[c.WorkloadID]; ok {
		return reject(protocol.WorkloadIDUsed, "workload ID has already been used")
	}
	if !m.inventory.Ready || time.Since(m.observed) > 3*time.Duration(m.config.ReconcileSeconds)*time.Second {
		return reject(protocol.NodeUnavailable, "node inventory is unavailable or stale")
	}
	if user, ok := s.Users[c.UserID]; ok && user.Archived {
		return reject(protocol.UserArchived, "user ID is archived; restore it before launching")
	}
	reused := false
	result := Result{Command: c, Operation: "play", Outcome: protocol.Accepted, WorkloadID: c.WorkloadID, Reused: &reused, Display: &display}
	for _, w := range s.Workloads {
		if w.UserID == c.UserID && w.Entry.Definition.ID == c.SoftwareID && !w.Terminal() {
			reused = true
			result.WorkloadID = w.ID
			effective := w.EffectiveDisplay()
			result.Display = &effective
			return result
		}
	}
	var lobbyID string
	if remote {
		if lobby, ok := playerLobby(s.Lobbies, c.UserID); ok {
			if lobby.Members[c.UserID] || !m.LobbiesEnabled() || !m.lobbyReady[lobby.ID] {
				return reject(protocol.NodeUnavailable, "Lobby network is preparing, unavailable, or being detached")
			}
			lobbyID = lobby.ID
		}
	}
	now := time.Now().UTC()
	if _, ok := s.Users[c.UserID]; !ok {
		s.Users[c.UserID] = User{ID: c.UserID, DisplayName: c.UserID, Created: now, Updated: now}
	}
	state, deadline := "starting", now.Add(m.config.StartupTimeout())
	if _, ok := m.runtime.(ImageSource); ok && preparedImage == "" {
		state, deadline = "preparing", now.Add(m.config.PreparationTimeout())
	}
	s.Workloads[c.WorkloadID] = Workload{LobbyID: lobbyID, Display: &display, ID: c.WorkloadID, UserID: c.UserID, Entry: entry, State: state, ImageID: preparedImage, Created: now, Updated: now, Deadline: deadline}
	return result
}
func acceptStop(s *State, c Command) Result {
	w, ok := s.Workloads[c.WorkloadID]
	if !ok {
		return rejected("stop", c, protocol.WorkloadNotFound, "unknown workload")
	}
	if !w.Terminal() && w.State != "stopping" {
		w.State = "stopping"
		w.Reason = "userStopped"
		w.Failure = false
		w.Updated = time.Now().UTC()
		s.Workloads[w.ID] = w
	}
	return Result{Command: c, Operation: "stop", Outcome: protocol.Accepted, WorkloadID: c.WorkloadID}
}
func migrateCommands(s *State) error {
	for id, r := range s.Commands {
		if r.Outcome == "" {
			w, ok := s.Workloads[r.WorkloadID]
			if !ok {
				return fmt.Errorf("command %s refers to an unknown workload", id)
			}
			r.Outcome = protocol.Accepted
			if r.Operation == "play" {
				reused := r.WorkloadID != r.Command.WorkloadID
				display := w.EffectiveDisplay()
				r.Reused = &reused
				r.Display = &display
			}
			s.Commands[id] = r
		}
	}
	return nil
}
func validateCommandHistory(s State) error {
	for id, r := range s.Commands {
		if !ValidID(id) || id != r.Command.ID {
			return fmt.Errorf("invalid persisted command %q", id)
		}
		wire := WireResult("validation", r)
		if _, err := protocol.Encode(&wire); err != nil {
			return fmt.Errorf("invalid persisted command %s: %w", id, err)
		}
		if r.Outcome == protocol.Unavailable || r.Code == protocol.CommandConflict {
			return fmt.Errorf("non-durable command outcome in history")
		}
		if r.Outcome == protocol.Accepted {
			w, ok := s.Workloads[r.WorkloadID]
			if !ok || !ValidID(r.Command.WorkloadID) || r.Operation == "stop" && r.WorkloadID != r.Command.WorkloadID || r.Operation == "play" && (w.UserID != r.Command.UserID || w.Entry.Definition.ID != r.Command.SoftwareID) {
				return fmt.Errorf("invalid command workload ownership")
			}
			if r.Operation == "play" && (*r.Reused != (r.WorkloadID != r.Command.WorkloadID) || *r.Display != w.EffectiveDisplay()) {
				return fmt.Errorf("invalid persisted play result")
			}
		}
	}
	return nil
}
