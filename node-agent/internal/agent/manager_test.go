package agent

import (
	"context"
	"errors"
	"testing"
	"time"
)

type memoryStore struct {
	state   State
	failure error
}

func (s *memoryStore) Load() (State, error) { return clone(s.state), nil }
func (s *memoryStore) Save(state State) error {
	if s.failure != nil {
		return s.failure
	}
	s.state = clone(state)
	return nil
}

type fakeCatalog struct {
	entries []Entry
	err     error
}

func (c fakeCatalog) List(context.Context) ([]Entry, error) { return c.entries, c.err }

type fakeRuntime struct {
	containers                                     []Container
	inventoryErr, createErr, removeErr, resolveErr error
	creates, starts, removes                       int
	ready                                          bool
	onCreate                                       func()
}

func (r *fakeRuntime) Inventory(context.Context) ([]Container, error) {
	return r.containers, r.inventoryErr
}
func (r *fakeRuntime) ResolveImage(context.Context, Entry) (string, error) {
	return "sha256:fixed", r.resolveErr
}
func (r *fakeRuntime) Create(_ context.Context, w Workload) error {
	r.creates++
	if r.onCreate != nil {
		r.onCreate()
	}
	if r.createErr != nil {
		return r.createErr
	}
	r.containers = append(r.containers, Container{WorkloadID: w.ID, UserID: w.UserID, SoftwareID: w.Entry.Definition.ID, Version: w.Entry.Definition.Version, ExitCode: -1})
	return nil
}
func (r *fakeRuntime) Start(_ context.Context, w Workload) error {
	r.starts++
	for i := range r.containers {
		if r.containers[i].WorkloadID == w.ID {
			r.containers[i].Running = true
			r.containers[i].AgentURL = "http://127.0.0.1:43210"
		}
	}
	return nil
}
func (r *fakeRuntime) Ready(context.Context, Workload) (bool, error) { return r.ready, nil }
func (r *fakeRuntime) Remove(_ context.Context, w Workload) (bool, error) {
	r.removes++
	if r.removeErr != nil {
		return false, r.removeErr
	}
	next := []Container{}
	for _, c := range r.containers {
		if c.WorkloadID != w.ID {
			next = append(next, c)
		}
	}
	r.containers = next
	return false, nil
}
func testEntry() Entry {
	return Entry{Definition: Definition{ID: "openarena", Version: "0.8.8", Name: "OpenArena", Image: "registry.example.test/kumori/openarena@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", Platform: "Linux", Mounts: []Mount{{"software", "/opt/openarena"}, {"player", "/home/player/.openarena"}}, Launch: LaunchProfile{Width: 1280, Height: 720, FPS: 60}}, Storage: SoftwareStorage{Server: "192.168.1.2", Port: "2049", Export: "/openarena/0.8.8", Protocol: "nfs4", Access: "read-only"}}
}
func testManager(t *testing.T) (*Manager, *fakeRuntime, *memoryStore) {
	t.Helper()
	r := &fakeRuntime{ready: true}
	s := &memoryStore{}
	m, err := NewManager(Config{NodeID: "test-node", StartupSeconds: 180, ReconcileSeconds: 2}, r, fakeCatalog{entries: []Entry{testEntry()}}, nil, s)
	if err != nil {
		t.Fatal(err)
	}
	m.Reconcile(context.Background())
	return m, r, s
}
func command(id, work string) Command {
	return Command{ID: id, WorkloadID: work, UserID: "alice", SoftwareID: "openarena", Expires: time.Now().Add(time.Minute)}
}
func launchRunning(t *testing.T, m *Manager, id string) {
	t.Helper()
	if _, err := m.Play(context.Background(), command("play-"+id, id)); err != nil {
		t.Fatal(err)
	}
	for range 3 {
		m.Reconcile(context.Background())
	}
	if m.current(id).State != "running" {
		t.Fatalf("not running: %+v", m.current(id))
	}
}
func TestDuplicateLaunchVersionExclusionAndStaleStop(t *testing.T) {
	m, r, _ := testManager(t)
	launchRunning(t, m, "first")
	newer := testEntry()
	newer.Definition.Version = "newer"
	newer.Storage.Export = "/openarena/newer"
	m.catalog = fakeCatalog{entries: []Entry{newer}}
	result, err := m.Play(context.Background(), command("second-click", "second"))
	if err != nil || result.WorkloadID != "first" {
		t.Fatalf("duplicate: %+v %v", result, err)
	}
	retry := command("play-first", "first")
	if _, err := m.Play(context.Background(), retry); err != nil {
		t.Fatal(err)
	}
	retry.UserID = "bob"
	if _, err := m.Play(context.Background(), retry); err == nil {
		t.Fatal("conflicting retry accepted")
	}
	if r.creates != 1 {
		t.Fatal("created duplicate containers")
	}
	if _, err := m.Stop(context.Background(), command("stop-first", "first")); err != nil {
		t.Fatal(err)
	}
	m.Reconcile(context.Background())
	launchRunning(t, m, "replacement")
	if _, err := m.Stop(context.Background(), command("delayed-stop", "first")); err != nil {
		t.Fatal(err)
	}
	if m.current("replacement").State != "running" {
		t.Fatal("stale stop affected replacement")
	}
	if _, err := m.Play(context.Background(), command("resurrect", "first")); err == nil {
		t.Fatal("resurrected old ID")
	}
}
func TestStopDuringCreationAndCleanupRetry(t *testing.T) {
	m, r, _ := testManager(t)
	r.onCreate = func() {
		if _, err := m.Stop(context.Background(), command("cancel", "first")); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := m.Play(context.Background(), command("play", "first")); err != nil {
		t.Fatal(err)
	}
	m.Reconcile(context.Background())
	r.removeErr = errors.New("daemon busy")
	m.Reconcile(context.Background())
	if m.current("first").State != "stopping" {
		t.Fatal("cleanup failure released lock")
	}
	result, err := m.Play(context.Background(), command("duplicate", "new"))
	if err != nil || result.WorkloadID != "first" {
		t.Fatal("cleanup allowed a second writer")
	}
	r.removeErr = nil
	m.Reconcile(context.Background())
	if m.current("first").State != "stopped" || r.starts != 0 {
		t.Fatal("cancelled game started or cleanup incomplete")
	}
}
func TestRestartRecoversRunningContainer(t *testing.T) {
	m, r, s := testManager(t)
	launchRunning(t, m, "first")
	recovered, err := NewManager(m.config, r, m.catalog, nil, s)
	if err != nil {
		t.Fatal(err)
	}
	if recovered.Snapshot().Inventory.Ready {
		t.Fatal("ready before reconciliation")
	}
	recovered.Reconcile(context.Background())
	if recovered.current("first").State != "running" || r.creates != 1 {
		t.Fatal("restart duplicated or lost game")
	}
}
func TestFailureAndExitOutcomes(t *testing.T) {
	for _, scenario := range []string{"normal-exit", "crash", "missing", "timeout", "missing-image"} {
		t.Run(scenario, func(t *testing.T) {
			m, r, _ := testManager(t)
			if scenario == "missing-image" {
				r.resolveErr = errors.New("missing image")
			}
			if scenario == "timeout" {
				r.ready = false
			}
			if _, err := m.Play(context.Background(), command("play", "first")); err != nil {
				t.Fatal(err)
			}
			for range 3 {
				m.Reconcile(context.Background())
			}
			switch scenario {
			case "normal-exit":
				r.containers[0].Running = false
				r.containers[0].ExitCode = 0
			case "crash":
				r.containers[0].Running = false
				r.containers[0].ExitCode = 139
			case "missing":
				r.containers = nil
			case "timeout":
				_ = m.update("first", func(w *Workload) { w.Deadline = time.Now().Add(-time.Second) })
			}
			for range 3 {
				m.Reconcile(context.Background())
			}
			expected := "failed"
			if scenario == "normal-exit" {
				expected = "stopped"
			}
			if w := m.current("first"); w.State != expected {
				t.Fatalf("%+v", w)
			}
		})
	}
}
func TestUnavailableInventoryAndPersistenceFailClosed(t *testing.T) {
	m, r, s := testManager(t)
	r.inventoryErr = errors.New("Docker offline")
	m.Reconcile(context.Background())
	if _, err := m.Play(context.Background(), command("play", "first")); err == nil {
		t.Fatal("launch accepted with unknown inventory")
	}
	r.inventoryErr = nil
	m.Reconcile(context.Background())
	s.failure = errors.New("disk full")
	if _, err := m.Play(context.Background(), command("new-play", "first")); err == nil {
		t.Fatal("accepted without persistence")
	}
	if r.creates != 0 || m.Snapshot().Inventory.Ready {
		t.Fatal("persistence failure not fenced")
	}
}
func TestTwoUsersAndCatalogVersionChange(t *testing.T) {
	m, _, _ := testManager(t)
	launchRunning(t, m, "alice-game")
	bob := command("play-bob", "bob-game")
	bob.UserID = "bob"
	if _, err := m.Play(context.Background(), bob); err != nil {
		t.Fatal(err)
	}
	for range 3 {
		m.Reconcile(context.Background())
	}
	if m.current("bob-game").State != "running" {
		t.Fatal("second user could not run")
	}
	stale := command("old-version", "old")
	stale.SoftwareVersion = "older"
	if _, err := m.Play(context.Background(), stale); err == nil {
		t.Fatal("stale catalog version accepted")
	}
}
func TestUnrecognizedOwnedContainerBlocksLaunch(t *testing.T) {
	m, r, _ := testManager(t)
	r.containers = []Container{{WorkloadID: "orphan"}}
	m.Reconcile(context.Background())
	if m.Snapshot().Inventory.Ready || r.removes != 0 {
		t.Fatal("orphan silently ignored or removed")
	}
}

func TestOrphanDoesNotPreventKnownWorkloadCleanup(t *testing.T) {
	m, r, _ := testManager(t)
	launchRunning(t, m, "first")
	r.containers = append(r.containers, Container{WorkloadID: "orphan"})
	m.Reconcile(context.Background())
	if _, err := m.Stop(context.Background(), command("stop", "first")); err != nil {
		t.Fatal(err)
	}
	m.Reconcile(context.Background())
	if m.current("first").State != "stopped" {
		t.Fatal("unrelated orphan blocked safe cleanup")
	}
	if len(r.containers) != 1 || r.containers[0].WorkloadID != "orphan" {
		t.Fatal("orphan was modified")
	}
}

func TestLateCreatedContainerReapedAfterCreateFailure(t *testing.T) {
	for _, tc := range []struct {
		name      string
		auxiliary bool
	}{
		{name: "late-helper", auxiliary: true},
		{name: "late-main", auxiliary: false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			m, r, _ := testManager(t)
			r.createErr = errors.New("docker failed: signal: killed:")
			if _, err := m.Play(context.Background(), command("play-first", "first")); err != nil {
				t.Fatal(err)
			}
			// First reconcile attempts Create and fails to stopping; second runs Remove and marks failed.
			m.Reconcile(context.Background())
			m.Reconcile(context.Background())
			w := m.current("first")
			if w.State != "failed" || !w.CreateAttempted {
				t.Fatalf("expected failed workload after create timeout, got %+v", w)
			}
			removesBefore := r.removes

			// Dockerd finishes the timed-out container create after Remove already succeeded.
			r.containers = []Container{{
				Auxiliary:  tc.auxiliary,
				WorkloadID: w.ID,
				UserID:     w.UserID,
				SoftwareID: w.Entry.Definition.ID,
				Version:    w.Entry.Definition.Version,
				Running:    false,
				ExitCode:   -1,
			}}

			m.Reconcile(context.Background())
			if r.removes != removesBefore+1 || len(r.containers) != 0 {
				t.Fatalf("late container was not reaped: removes=%d containers=%+v", r.removes, r.containers)
			}
			if m.current("first").State != "failed" {
				t.Fatalf("workload state changed during late cleanup: %+v", m.current("first"))
			}

			// Next reconcile confirms clean inventory and unblocks new launches.
			m.Reconcile(context.Background())
			if !m.Snapshot().Inventory.Ready {
				t.Fatalf("inventory remained blocked after late cleanup: %+v", m.Snapshot().Inventory)
			}
			r.createErr = nil
			if _, err := m.Play(context.Background(), command("play-second", "second")); err != nil {
				t.Fatalf("new launch blocked after late cleanup: %v", err)
			}
		})
	}
}

func TestTerminalUnexpectedContainerNotAutoRemoved(t *testing.T) {
	for _, tc := range []struct {
		name      string
		container func(w Workload) Container
	}{
		{
			name: "running-container",
			container: func(w Workload) Container {
				return Container{WorkloadID: w.ID, UserID: w.UserID, SoftwareID: w.Entry.Definition.ID, Version: w.Entry.Definition.Version, Running: true, ExitCode: 0}
			},
		},
		{
			name: "mismatched-user-helper",
			container: func(w Workload) Container {
				return Container{Auxiliary: true, WorkloadID: w.ID, UserID: "bob", SoftwareID: w.Entry.Definition.ID, Version: w.Entry.Definition.Version, Running: false, ExitCode: -1}
			},
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			m, r, _ := testManager(t)
			r.createErr = errors.New("create failed")
			if _, err := m.Play(context.Background(), command("play-first", "first")); err != nil {
				t.Fatal(err)
			}
			m.Reconcile(context.Background())
			m.Reconcile(context.Background())
			removesBefore := r.removes

			r.containers = []Container{tc.container(m.current("first"))}
			m.Reconcile(context.Background())
			if m.Snapshot().Inventory.Ready || r.removes != removesBefore {
				t.Fatalf("unexpected container was auto-removed or ignored: ready=%v removes=%d->%d", m.Snapshot().Inventory.Ready, removesBefore, r.removes)
			}
		})
	}
}
