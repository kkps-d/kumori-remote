package server

import (
	"context"
	"errors"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"
)

func TestDurableRejectionAndAliasValidation(t *testing.T) {
	f := setup(t)
	f.account(t, "alice", "save")
	token := f.enroll(t)
	node := startAuthority(t, f, token, filepath.Join(t.TempDir(), "ledger.json"))
	eventually(t, f.ready)
	node.mu.Lock()
	node.holdCommands = true
	node.mu.Unlock()
	player := newBrowser(t, f.http.URL, "alice")
	intent := createLaunch(t, f, player, "first")
	var command protocol.CommandMessage
	select {
	case command = <-node.received:
	case <-time.After(3 * time.Second):
		t.Fatal("command not sent")
	}
	rejected := protocol.Result{Header: node.header("result"), CommandID: command.Command.CommandID, Operation: protocol.Play, Outcome: protocol.Rejected, Code: protocol.CatalogChanged, Message: "catalog changed"}
	node.mu.Lock()
	node.state.Results[rejected.CommandID] = rejected
	if err := node.save(); err != nil {
		t.Fatal(err)
	}
	node.mu.Unlock()
	if err := node.write(&rejected); err != nil {
		t.Fatal(err)
	}
	eventually(t, func() bool { return intentStatus(f, intent.ID, "rejected") })
	retry := createLaunch(t, f, player, "first")
	if retry.ID != intent.ID || retry.Status != "rejected" {
		t.Fatal("HTTP retry revived rejected launch")
	}
	if err := f.store.Transact(context.Background(), func(s *domain.State) error {
		reused := true
		result := protocol.Result{Header: node.header("result"), CommandID: command.Command.CommandID, Operation: protocol.Play, Outcome: protocol.Accepted, WorkloadID: "other-player", Reused: &reused, Display: &protocol.Display{Width: 1280, Height: 720, FPS: 60}}
		return applyResult(s, result)
	}); err != nil {
		t.Fatal(err)
	}
	state, _ := f.store.Read(context.Background())
	if state.Observation.Fault == "" || state.Commands[command.Command.CommandID].Result.Outcome != protocol.Rejected {
		t.Fatal("contradictory acceptance replaced durable rejection")
	}
}

type failingRepository struct {
	failReadAfterWrite atomic.Bool
	domain.Repository
	fail         atomic.Bool
	readFailures atomic.Int64
}

func (f *failingRepository) Read(ctx context.Context) (domain.State, error) {
	if f.readFailures.Load() > 0 && f.readFailures.Add(-1) >= 0 {
		return domain.State{}, errors.New("temporary read failure")
	}
	return f.Repository.Read(ctx)
}

func (f *failingRepository) Transact(ctx context.Context, fn func(*domain.State) error) error {
	if f.fail.Load() {
		return errors.New("disk unavailable")
	}
	err := f.Repository.Transact(ctx, fn)
	if err == nil && f.failReadAfterWrite.Swap(false) {
		f.readFailures.Store(1)
	}
	return err
}
func TestPersistenceFailureDoesNotDispatch(t *testing.T) {
	f := setup(t)
	f.account(t, "alice", "save")
	token := f.enroll(t)
	node := startAuthority(t, f, token, filepath.Join(t.TempDir(), "ledger.json"))
	eventually(t, f.ready)
	player := newBrowser(t, f.http.URL, "alice")
	f.failure.fail.Store(true)
	player.expect(t, "POST", "/api/v1/play", "no-commit", launchBody(t, player), 503)
	f.failure.fail.Store(false)
	state, _ := f.store.Read(context.Background())
	if len(state.Intents) != 0 || len(state.Commands) != 0 {
		t.Fatal("failed persistence exposed intent")
	}
	node.mu.Lock()
	defer node.mu.Unlock()
	if len(node.state.Workloads) != 0 {
		t.Fatal("failed persistence launched game")
	}
}

func TestRejectedStopBackoffSurvivesReconnect(t *testing.T) {
	f := setup(t)
	f.account(t, "alice", "save")
	token := f.enroll(t)
	path := filepath.Join(t.TempDir(), "ledger.json")
	node := startAuthority(t, f, token, path)
	eventually(t, f.ready)
	player := newBrowser(t, f.http.URL, "alice")
	intent := createLaunch(t, f, player, "launch")
	eventually(t, func() bool { return intentStatus(f, intent.ID, "accepted") })
	node.mu.Lock()
	node.holdCommands = true
	node.mu.Unlock()
	player.expect(t, "POST", "/api/v1/workloads/"+intent.ID+"/stop", "stop", map[string]any{}, 202)
	var first protocol.CommandMessage
	for first.Operation != protocol.Stop {
		select {
		case first = <-node.received:
		case <-time.After(3 * time.Second):
			t.Fatal("Stop missing")
		}
	}
	rejected := protocol.Result{Header: node.header("result"), CommandID: first.Command.CommandID, Operation: protocol.Stop, Outcome: protocol.Rejected, Code: protocol.NodeUnavailable, Message: "node unavailable"}
	node.mu.Lock()
	node.state.Results[rejected.CommandID] = rejected
	if err := node.save(); err != nil {
		t.Fatal(err)
	}
	node.mu.Unlock()
	if err := node.write(&rejected); err != nil {
		t.Fatal(err)
	}
	eventually(t, func() bool {
		s, _ := f.store.Read(context.Background())
		return !s.Commands[rejected.CommandID].RetryAfter.IsZero()
	})
	if err := f.store.Transact(context.Background(), func(s *domain.State) error {
		command := s.Commands[rejected.CommandID]
		if command.RetryAfter.Sub(time.Now()) > time.Second {
			t.Fatal("unexpected first delay")
		}
		command.RetryAfter = time.Now().Add(time.Hour)
		s.Commands[command.ID] = command
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	node.conn.CloseNow()
	eventually(t, func() bool { return !f.ready() })
	recovered := startAuthority(t, f, token, path)
	eventually(t, f.ready)
	select {
	case command := <-recovered.received:
		t.Fatal("backoff reset on reconnect", command)
	case <-time.After(300 * time.Millisecond):
	}
	if err := f.store.Transact(context.Background(), func(s *domain.State) error {
		command := s.Commands[rejected.CommandID]
		command.RetryAfter = time.Now().Add(-time.Second)
		s.Commands[command.ID] = command
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	select {
	case command := <-recovered.received:
		if command.Operation != protocol.Stop || command.Command.CommandID == first.Command.CommandID || command.Command.WorkloadID != first.Command.WorkloadID {
			t.Fatal("invalid replacement Stop", command)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("Stop did not resume after backoff")
	}
	state, _ := f.store.Read(context.Background())
	if len(state.Commands) != 3 {
		t.Fatal("Stop commands grew during backoff", len(state.Commands))
	}
	if delay := stopRetryDelay(&state, intent.ID); delay != 2*time.Second {
		t.Fatal("missing exponential delay", delay)
	}
	for i := 0; i < 10; i++ {
		state.Commands[string(rune('a'+i))] = domain.Dispatch{IntentID: intent.ID, Operation: protocol.Stop, Finished: true}
	}
	if stopRetryDelay(&state, intent.ID) != 30*time.Second {
		t.Fatal("backoff is not capped")
	}
}

func TestResultResolvesLookupOnlyAfterPersistence(t *testing.T) {
	f := setup(t)
	f.account(t, "alice", "save")
	node := startAuthority(t, f, f.enroll(t), filepath.Join(t.TempDir(), "ledger.json"))
	eventually(t, f.ready)
	node.mu.Lock()
	node.holdCommands = true
	node.mu.Unlock()
	player := newBrowser(t, f.http.URL, "alice")
	createLaunch(t, f, player, "launch")
	command := <-node.received
	f.app.mu.Lock()
	link := f.app.link
	f.app.mu.Unlock()
	result := &protocol.Result{Header: node.header("result"), CommandID: command.Command.CommandID, Operation: protocol.Play, Outcome: protocol.Rejected, Code: protocol.CatalogChanged, Message: "changed"}
	f.failure.fail.Store(true)
	if err := link.receive(context.Background(), result, 0); err == nil {
		t.Fatal("failed write succeeded")
	}
	f.failure.fail.Store(false)
	f.app.mu.Lock()
	resolved := link.lookedUp[result.CommandID]
	f.app.mu.Unlock()
	if resolved {
		t.Fatal("unpersisted result marked resolved")
	}
	unavailable := *result
	unavailable.Outcome = protocol.Unavailable
	if err := link.receive(context.Background(), &unavailable, 0); err != nil {
		t.Fatal(err)
	}
	f.app.mu.Lock()
	resolved = link.lookedUp[result.CommandID]
	f.app.mu.Unlock()
	if resolved {
		t.Fatal("unavailable result suppresses recovery")
	}
	if err := link.receive(context.Background(), result, 0); err != nil {
		t.Fatal(err)
	}
	f.app.mu.Lock()
	resolved = link.lookedUp[result.CommandID]
	link.sent[result.CommandID] = time.Now().Add(-protocol.ResultWait)
	f.app.mu.Unlock()
	if !resolved {
		t.Fatal("durable result not resolved")
	}
	if err := link.pump(context.Background()); err != nil {
		t.Fatal(err)
	}
	f.app.mu.Lock()
	pending := len(link.lookups)
	f.app.mu.Unlock()
	if pending != 0 {
		t.Fatal("redundant lookup after known result")
	}
}

func TestReconcilePreservesDurableIntentDecisions(t *testing.T) {
	for _, status := range []string{"recoveryFault", "rejected"} {
		for _, lifecycle := range []string{"running", "stopped", "failed"} {
			s := domain.State{Intents: map[string]domain.Intent{"intent": {ID: "intent", Status: status, RequestedWorkloadID: "work", UserID: "alice", SoftwareID: "game", Desired: "running"}}, Observation: domain.Observation{Workloads: map[string]protocol.Workload{"work": {WorkloadID: "work", UserID: "alice", SoftwareID: "game", State: lifecycle}}}}
			reconcileIntents(&s)
			if s.Intents["intent"].Status != status || s.Intents["intent"].ActualWorkloadID != "" {
				t.Fatal("durable decision overwritten", s.Intents)
			}
		}
	}
}
