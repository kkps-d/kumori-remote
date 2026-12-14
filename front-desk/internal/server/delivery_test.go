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
	domain.Repository
	fail atomic.Bool
}

func (f *failingRepository) Transact(ctx context.Context, fn func(*domain.State) error) error {
	if f.fail.Load() {
		return errors.New("disk unavailable")
	}
	return f.Repository.Transact(ctx, fn)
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
