package sqlstore

import (
	"context"
	"testing"
	"time"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
)

func TestStopRetryDeadlineSurvivesStoreReopen(t *testing.T) {
	directory := t.TempDir()
	store, err := Open(directory)
	if err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().UTC().Add(time.Hour)
	ctx := context.Background()
	err = store.Transact(ctx, func(s *domain.State) error {
		s.Accounts["alice"] = domain.StoredAccount{Account: domain.Account{ID: "alice", Username: "alice"}, PlayerID: "save"}
		s.Intents["intent"] = domain.Intent{ID: "intent", AccountID: "alice", Desired: "stopped", Status: "pendingStop"}
		s.Commands["stop"] = domain.Dispatch{ID: "stop", IntentID: "intent", Operation: protocol.Stop, Finished: true, RetryAfter: deadline}
		s.Commands["legacy"] = domain.Dispatch{ID: "legacy", IntentID: "intent", Operation: protocol.Stop, Finished: true}
		return nil
	})
	if err != nil {
		store.Close()
		t.Fatal(err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err = Open(directory)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	state, err := store.Read(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if !state.Commands["stop"].RetryAfter.Equal(deadline) || !state.Commands["legacy"].RetryAfter.IsZero() {
		t.Fatal("retry metadata changed across reopen", state.Commands)
	}
}
