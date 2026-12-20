package agent

import (
	"context"
	"errors"
	"fmt"
	"sync"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
)

var (
	ErrConnectionFenced   = errors.New("management connection is no longer active")
	ErrAdmissionQueueFull = errors.New("management admission queue is full; close and recover")
)

type AdmissionReply struct {
	Result *protocol.Result
	Lookup *protocol.LookupResult
	Err    error
}
type admissionJob struct {
	command *protocol.CommandMessage
	lookup  *protocol.Lookup
	reply   chan AdmissionReply
}

// Admission is the bounded FIFO for one connection. The socket reader enqueues
// without waiting on catalog IO and can continue handling heartbeats. On overflow
// the caller must close the connection and recover through durable history.
type Admission struct {
	manager      *Manager
	connectionID string
	generation   uint64
	ctx          context.Context
	cancel       context.CancelFunc
	mu           sync.Mutex
	closed       bool
	queue        chan admissionJob
}

func (m *Manager) StateID() string { m.mu.Lock(); defer m.mu.Unlock(); return m.state.StateID }

// ActivateConnection must only follow authenticated and approved hello/welcome.
// It fences old admissions immediately, including a Play blocked in catalog IO.
func (m *Manager) ActivateConnection(id string) (*Admission, error) {
	if !protocol.ValidID(id) {
		return nil, fmt.Errorf("invalid connection ID")
	}
	m.mu.Lock()
	m.connectionGeneration++
	generation := m.connectionGeneration
	m.connectionID = id
	m.mu.Unlock()
	ctx, cancel := context.WithCancel(context.Background())
	admission := &Admission{manager: m, connectionID: id, generation: generation, ctx: ctx, cancel: cancel, queue: make(chan admissionJob, protocol.MaxPendingAdmissions)}
	go admission.run()
	return admission, nil
}

// checkFence is called under mu at lookup and in the acceptance critical section.
func (m *Manager) checkFence(generation uint64) error {
	if generation != 0 && (generation != m.connectionGeneration || m.connectionID == "") {
		return ErrConnectionFenced
	}
	return nil
}
func (a *Admission) Close() {
	a.mu.Lock()
	if !a.closed {
		a.closed = true
		a.cancel()
		close(a.queue)
		a.manager.mu.Lock()
		if a.generation == a.manager.connectionGeneration {
			a.manager.connectionID = ""
		}
		a.manager.mu.Unlock()
	}
	a.mu.Unlock()
}
func (a *Admission) enqueue(job admissionJob) (<-chan AdmissionReply, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.closed {
		return nil, ErrConnectionFenced
	}
	a.manager.mu.Lock()
	err := a.manager.checkFence(a.generation)
	a.manager.mu.Unlock()
	if err != nil {
		return nil, err
	}
	job.reply = make(chan AdmissionReply, 1)
	select {
	case a.queue <- job:
		return job.reply, nil
	default:
		return nil, ErrAdmissionQueueFull
	}
}
func (a *Admission) Command(message protocol.CommandMessage) (<-chan AdmissionReply, error) {
	if message.ConnectionID != a.connectionID || message.Type != "command" {
		return nil, ErrConnectionFenced
	}
	if _, err := protocol.Encode(&message); err != nil {
		return nil, err
	}
	message = clone(message)
	return a.enqueue(admissionJob{command: &message})
}
func (a *Admission) Lookup(message protocol.Lookup) (<-chan AdmissionReply, error) {
	if message.ConnectionID != a.connectionID || message.Type != "lookup" {
		return nil, ErrConnectionFenced
	}
	if _, err := protocol.Encode(&message); err != nil {
		return nil, err
	}
	message = clone(message)
	return a.enqueue(admissionJob{lookup: &message})
}
func (a *Admission) run() {
	for job := range a.queue {
		reply := AdmissionReply{}
		if job.command != nil {
			r, err := a.manager.admit(a.ctx, string(job.command.Operation), LocalCommand(job.command.Command), a.generation)
			if r.Outcome != "" {
				wire := WireResult(a.connectionID, r)
				reply.Result = &wire
			} else {
				reply.Err = err
			}
		} else {
			a.manager.admissionMu.Lock()
			a.manager.mu.Lock()
			reply.Err = a.manager.checkFence(a.generation)
			if reply.Err == nil && a.manager.storageError != "" {
				reply.Err = errors.New("command history persistence is uncertain; repair storage and restart")
			}
			if reply.Err == nil {
				result := protocol.LookupResult{Header: protocol.Header{Type: "lookup.result", ConnectionID: a.connectionID}, RequestID: job.lookup.RequestID, Results: make([]protocol.LookupEntry, 0, len(job.lookup.CommandIDs))}
				for _, id := range job.lookup.CommandIDs {
					entry := protocol.LookupEntry{CommandID: id, Status: "unknown"}
					if r, ok := a.manager.state.Commands[id]; ok {
						wire := WireResult(a.connectionID, r)
						entry.Status = string(r.Outcome)
						entry.Result = &wire
					}
					result.Results = append(result.Results, entry)
				}
				reply.Lookup = &result
			}
			a.manager.mu.Unlock()
			a.manager.admissionMu.Unlock()
		}
		job.reply <- reply
		close(job.reply)
	}
}
func LocalCommand(c protocol.Command) Command {
	result := Command{ID: c.CommandID, WorkloadID: c.WorkloadID, UserID: c.UserID, SoftwareID: c.SoftwareID, SoftwareVersion: c.SoftwareVersion, CatalogRevision: c.CatalogRevision, Expires: c.ExpiresAt}
	if c.Display != nil {
		result.Display = &DisplayOverrides{Width: c.Display.Width, Height: c.Display.Height, FPS: c.Display.FPS}
	}
	return clone(result)
}
func WireResult(connectionID string, r Result) protocol.Result {
	result := protocol.Result{Header: protocol.Header{Type: "result", ConnectionID: connectionID}, CommandID: r.Command.ID, Operation: protocol.Operation(r.Operation), Outcome: r.Outcome, Code: r.Code, Message: r.Message}
	if r.Outcome == protocol.Accepted {
		result.WorkloadID = r.WorkloadID
		if r.Operation == "play" {
			result.Reused = clone(r.Reused)
			if r.Display != nil {
				display := wireDisplay(*r.Display)
				result.Display = &display
			}
		}
	}
	return result
}
func wireDisplay(d DisplaySettings) protocol.Display {
	return protocol.Display{Width: d.Width, Height: d.Height, FPS: d.FPS}
}
func WireUser(u User) protocol.User {
	return protocol.User{UserID: u.ID, DisplayName: u.DisplayName, Archived: u.Archived, CreatedAt: u.Created, UpdatedAt: u.Updated}
}
func WireWorkload(w Workload) protocol.Workload {
	result := protocol.Workload{WorkloadID: w.ID, UserID: w.UserID, SoftwareID: w.Entry.Definition.ID, SoftwareVersion: w.Entry.Definition.Version, State: w.State, Display: wireDisplay(w.EffectiveDisplay()), CreatedAt: w.Created, UpdatedAt: w.Updated, Reason: w.Reason, ImageID: w.ImageID, ForcedTermination: w.Forced}
	if w.State == "running" && protocol.ValidLocalAgentURL(w.AgentURL) {
		result.LocalAgentURL = w.AgentURL
	}
	if w.Diagnostic != "" {
		result.Diagnostic = "details available in local node status"
	}
	return result
}
func WireCatalog(e Entry) protocol.CatalogEntry {
	d := e.Definition
	return protocol.CatalogEntry{CoverID: CoverID(e), SoftwareID: d.ID, SoftwareVersion: d.Version, SoftwareName: d.Name, Description: d.Description, SoftwarePlatform: d.Platform, ExecutionEnvironment: d.Runtime, LaunchDefaults: protocol.Display{Width: d.Launch.Width, Height: d.Launch.Height, FPS: d.Launch.FPS}}
}
func safeDetail(detail string) string {
	if detail != "" {
		return "details available in local node status"
	}
	return ""
}
func WireCheck(c Check) protocol.Check {
	reason := safeDetail(c.Reason)
	if c.Reason == protocol.InventoryOwnershipConflictReason {
		reason = c.Reason
	}
	return protocol.Check{Ready: c.Ready, Reason: reason}
}
func wireDisk(d Disk) protocol.Disk {
	return protocol.Disk{TotalBytes: d.Total, AvailableBytes: d.Available, Error: safeDetail(d.Error)}
}

// WireReport never triggers sampling and excludes raw adapter errors/host paths.
func WireReport(r Report) *protocol.Report {
	if r.Observed.IsZero() {
		return nil
	}
	result := protocol.Report{SampleIntervalSeconds: r.SampleIntervalSeconds, ObservedAt: r.Observed, CPUCores: r.CPUCores, CPUPercent: r.CPUPercent, CPUError: safeDetail(r.CPUError), MemoryTotalBytes: r.MemoryTotal, MemoryAvailableBytes: r.MemoryAvailable, MemoryError: safeDetail(r.MemoryError), PlayerStorage: wireDisk(r.PlayerDisk), DockerStorage: wireDisk(r.DockerDisk), GPUs: make([]protocol.GPU, 0, len(r.GPUs)), Checks: map[string]protocol.Check{}}
	for _, g := range r.GPUs {
		result.GPUs = append(result.GPUs, protocol.GPU{PCI: g.PCI, Name: g.Name, Vendor: g.Vendor, Capabilities: append([]string{}, g.Capabilities...), Ready: g.Ready, UtilizationPercent: g.Utilization, MemoryTotalBytes: g.MemoryTotal, MemoryUsedBytes: g.MemoryUsed, Error: safeDetail(g.Error)})
	}
	for name, c := range r.Checks {
		result.Checks[name] = WireCheck(c)
	}
	return clone(&result)
}
