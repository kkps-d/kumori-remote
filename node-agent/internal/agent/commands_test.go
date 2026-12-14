package agent

import (
	"context"
	"errors"
	"reflect"
	"sync"
	"testing"
	"time"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
)

func TestRejectedCommandsRemainRejectedAfterRecovery(t *testing.T) {
	for _, scenario := range []string{"inventory", "catalog", "version", "revision", "display", "expired", "archived", "missing-software", "workload-id", "unknown-stop"} {
		t.Run(scenario, func(t *testing.T) {
			m, r, store := testManager(t)
			c := command("rejected", "requested")
			op := "play"
			want := protocol.NodeUnavailable
			switch scenario {
			case "inventory":
				r.inventoryErr = errors.New("offline")
				m.Reconcile(context.Background())
			case "catalog":
				m.catalog = fakeCatalog{err: errors.New("unreachable")}
				want = protocol.CatalogUnavailable
			case "version":
				c.SoftwareVersion = "older"
				want = protocol.CatalogChanged
			case "revision":
				c.CatalogRevision = "old"
				want = protocol.CatalogChanged
			case "display":
				c.Display = &DisplayOverrides{FPS: integer(0)}
				want = protocol.InvalidDisplay
			case "expired":
				c.Expires = time.Now().Add(-time.Second)
				want = protocol.CommandExpired
			case "archived":
				_, _ = m.CreateUser("alice", "Alice")
				_, _ = m.UpdateUser("alice", UserUpdate{Archived: boolValue(true)})
				want = protocol.UserArchived
			case "missing-software":
				c.SoftwareID = "missing"
				want = protocol.SoftwareUnavailable
			case "workload-id":
				launchRunning(t, m, "requested")
				want = protocol.WorkloadIDUsed
			case "unknown-stop":
				op = "stop"
				want = protocol.WorkloadNotFound
			}
			var result Result
			var err error
			if op == "play" {
				result, err = m.Play(context.Background(), c)
			} else {
				result, err = m.Stop(context.Background(), c)
			}
			if err == nil || result.Outcome != protocol.Rejected || result.Code != want {
				t.Fatalf("got %+v %v", result, err)
			}
			before := clone(store.state)
			restored, err := NewManager(m.config, r, fakeCatalog{entries: []Entry{testEntry()}}, nil, store)
			if err != nil {
				t.Fatal(err)
			}
			// Retry lookup must precede expiry and initial reconciliation checks.
			c.Expires = time.Now().Add(-time.Hour)
			var again Result
			if op == "play" {
				again, err = restored.Play(context.Background(), c)
			} else {
				again, err = restored.Stop(context.Background(), c)
			}
			if err == nil || !reflect.DeepEqual(result, again) || !reflect.DeepEqual(before, store.state) {
				t.Fatalf("retry changed durable rejection: %+v %v", again, err)
			}
		})
	}
}
func TestAcceptedRetryAndConflictPreserveOriginalOutcome(t *testing.T) {
	m, r, store := testManager(t)
	c := command("accepted", "work")
	c.Display = &DisplayOverrides{FPS: integer(45)}
	original, err := m.Play(context.Background(), c)
	if err != nil {
		t.Fatal(err)
	}
	m.catalog = fakeCatalog{err: errors.New("offline")}
	r.inventoryErr = errors.New("offline")
	m.Reconcile(context.Background())
	c.Expires = time.Now().Add(-time.Hour)
	retry, err := m.Play(context.Background(), c)
	if err != nil || !reflect.DeepEqual(original, retry) {
		t.Fatalf("lost acceptance: %+v %v", retry, err)
	}
	c.UserID = "other"
	conflict, err := m.Play(context.Background(), c)
	if err == nil || conflict.Code != protocol.CommandConflict {
		t.Fatalf("missing conflict: %+v %v", conflict, err)
	}
	if !reflect.DeepEqual(store.state.Commands[c.ID], original) {
		t.Fatal("conflict replaced original command")
	}
	retry.Display.FPS = 60
	if store.state.Commands[c.ID].Display.FPS != 45 {
		t.Fatal("returned display aliases state")
	}
}

func TestDuplicatePlayReturnsActualDisplayAndStopIsExact(t *testing.T) {
	m, _, _ := testManager(t)
	c := command("first", "actual")
	c.Display = &DisplayOverrides{FPS: integer(45)}
	if _, err := m.Play(context.Background(), c); err != nil {
		t.Fatal(err)
	}
	duplicate := command("second", "alias")
	duplicate.Display = &DisplayOverrides{FPS: integer(120)}
	r, err := m.Play(context.Background(), duplicate)
	if err != nil || r.Reused == nil || !*r.Reused || r.WorkloadID != "actual" || r.Display.FPS != 45 {
		t.Fatalf("bad alias: %+v %v", r, err)
	}
	if _, err := m.Stop(context.Background(), Command{ID: "stop-alias", WorkloadID: "alias", Expires: time.Now().Add(time.Minute)}); err == nil {
		t.Fatal("requested alias treated as actual workload")
	}
	if m.current("actual").State != "starting" {
		t.Fatal("unknown target affected existing workload")
	}
}

type countedCatalog struct {
	mu      sync.Mutex
	entries []Entry
	calls   int
}

func (c *countedCatalog) List(context.Context) ([]Entry, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.calls++
	return clone(c.entries), nil
}
func TestCatalogRevisionAndFrozenLaunchUseOneFetch(t *testing.T) {
	entry := testEntry()
	revision, err := CatalogRevision([]Entry{entry})
	if err != nil {
		t.Fatal(err)
	}
	edited := clone(entry)
	edited.Definition.Launch.Environment = map[string]string{"NEW_SETTING": "changed"}
	changed, _ := CatalogRevision([]Entry{edited})
	if revision == changed {
		t.Fatal("same-version launch edit kept old revision")
	}
	second := clone(entry)
	second.Definition.ID = "another"
	a, _ := CatalogRevision([]Entry{entry, second})
	b, _ := CatalogRevision([]Entry{second, entry})
	if a != b {
		t.Fatal("catalog ordering changed revision")
	}
	m, _, _ := testManager(t)
	cat := &countedCatalog{entries: []Entry{entry}}
	m.catalog = cat
	command := command("remote", "game")
	command.SoftwareVersion = entry.Definition.Version
	command.CatalogRevision = revision
	if _, err := m.Play(context.Background(), command); err != nil {
		t.Fatal(err)
	}
	if cat.calls != 1 || !reflect.DeepEqual(m.current("game").Entry, clone(entry)) {
		t.Fatal("launch did not freeze exactly the validated fetch")
	}
	cat.entries = []Entry{edited}
	command.ID = "stale"
	command.WorkloadID = "stale-game"
	result, err := m.Play(context.Background(), command)
	if err == nil || result.Code != protocol.CatalogChanged {
		t.Fatalf("stale same-version selection accepted: %+v %v", result, err)
	}
}
func TestVersionTwoMigrationPreservesSavesAndLegacyCommandResults(t *testing.T) {
	m, r, store := testManager(t)
	launchRunning(t, m, "legacy")
	s := clone(store.state)
	s.Version = 2
	s.StateID = ""
	legacy := s.Commands["play-legacy"]
	legacy.Outcome = ""
	legacy.Reused = nil
	legacy.Display = nil
	s.Commands["play-legacy"] = legacy
	w := s.Workloads["legacy"]
	w.Display = nil
	s.Workloads[w.ID] = w
	store.state = s
	restored, err := NewManager(m.config, r, m.catalog, nil, store)
	if err != nil {
		t.Fatal(err)
	}
	if restored.StateID() == "" || store.state.Version != 3 || !reflect.DeepEqual(s.Workloads, store.state.Workloads) || !reflect.DeepEqual(s.Users, store.state.Users) {
		t.Fatal("migration lost identity or launch/save data")
	}
	c := legacy.Command
	c.Expires = time.Now().Add(-time.Hour)
	result, err := restored.Play(context.Background(), c)
	if err != nil || result.Outcome != protocol.Accepted || result.Display == nil || result.Display.FPS != 60 {
		t.Fatalf("legacy acceptance not restored: %+v %v", result, err)
	}
	again, err := NewManager(m.config, r, m.catalog, nil, store)
	if err != nil || again.StateID() != restored.StateID() {
		t.Fatal("state identity changed across restart")
	}
	store.state = s
	store.failure = errors.New("disk full")
	if _, err := NewManager(m.config, r, m.catalog, nil, store); err == nil || store.state.Version != 2 || store.state.StateID != "" {
		t.Fatal("failed migration became visible")
	}
}
func TestPersistenceFailureIsUncertainAndDoesNotLaunch(t *testing.T) {
	m, r, store := testManager(t)
	store.failure = errors.New("disk full")
	result, err := m.Play(context.Background(), command("uncertain", "game"))
	if err == nil || result.Outcome != protocol.Unavailable || result.Code != protocol.PersistenceFailed || len(m.Snapshot().Workloads) != 0 || len(store.state.Commands) != 0 {
		t.Fatalf("unsafe persistence outcome: %+v %v", result, err)
	}
	m.Reconcile(context.Background())
	if r.creates != 0 {
		t.Fatal("created container after failed persistence")
	}
}

// A directory fsync can fail after rename: the caller must treat the outcome as
// uncertain even though the next process may recover the accepted record.
type saveThenFailStore struct {
	memoryStore
	failAfterSave bool
}

func (s *saveThenFailStore) Save(state State) error {
	if err := s.memoryStore.Save(state); err != nil {
		return err
	}
	if s.failAfterSave {
		return errors.New("directory sync failed after rename")
	}
	return nil
}
func TestPersistenceFailureAfterCommitRecoversOriginalAcceptance(t *testing.T) {
	runtime := &fakeRuntime{ready: true}
	store := &saveThenFailStore{}
	config := Config{NodeID: "node", StartupSeconds: 180, ReconcileSeconds: 2}
	catalog := fakeCatalog{entries: []Entry{testEntry()}}
	m, err := NewManager(config, runtime, catalog, nil, store)
	if err != nil {
		t.Fatal(err)
	}
	m.Reconcile(context.Background())
	store.failAfterSave = true
	c := command("lost-reply", "work")
	result, err := m.Play(context.Background(), c)
	if err == nil || result.Outcome != protocol.Unavailable || m.current("work").ID != "" {
		t.Fatal("ambiguous persistence reported definite acceptance")
	}
	admission, _ := m.ActivateConnection("connection")
	defer admission.Close()
	query, err := admission.Lookup(lookupMessage("connection", c.ID))
	if err != nil {
		t.Fatal(err)
	}
	if reply := receive(t, query); reply.Err == nil || reply.Lookup != nil {
		t.Fatal("uncertain history reported unknown")
	}
	store.failAfterSave = false
	recovered, err := NewManager(config, runtime, catalog, nil, store)
	if err != nil {
		t.Fatal(err)
	}
	c.Expires = time.Now().Add(-time.Hour)
	accepted, err := recovered.Play(context.Background(), c)
	if err != nil || accepted.Outcome != protocol.Accepted || accepted.WorkloadID != "work" || recovered.StateID() != m.StateID() {
		t.Fatalf("lost committed acceptance: %+v %v", accepted, err)
	}
}
func TestConcurrentDuplicateCommandsCommitOneOutcome(t *testing.T) {
	m, _, store := testManager(t)
	c := command("duplicate", "work")
	results := make(chan Result, 16)
	failures := make(chan error, 16)
	var group sync.WaitGroup
	for range 16 {
		group.Go(func() { result, err := m.Play(context.Background(), c); results <- result; failures <- err })
	}
	group.Wait()
	close(results)
	close(failures)
	for err := range failures {
		if err != nil {
			t.Fatal(err)
		}
	}
	original := store.state.Commands[c.ID]
	for result := range results {
		if !reflect.DeepEqual(result, original) {
			t.Fatal("concurrent retries produced different outcomes")
		}
	}
	if len(store.state.Workloads) != 1 || len(store.state.Commands) != 1 {
		t.Fatal("duplicate command produced extra records")
	}
}
