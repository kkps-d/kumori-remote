package linuxhost

import (
	"context"
	"testing"
	"time"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
)

func TestStateMigrationAndRejectionSurviveStoreReopen(t *testing.T) {
	directory := t.TempDir()
	store, err := OpenStore(directory)
	if err != nil {
		t.Fatal(err)
	}
	legacy := agent.State{Version: 2, NodeID: "node", Users: map[string]agent.User{}, Workloads: map[string]agent.Workload{}, Commands: map[string]agent.Result{}}
	if err := store.Save(legacy); err != nil {
		t.Fatal(err)
	}
	manager, err := agent.NewManager(agent.Config{NodeID: "node"}, nil, nil, nil, store)
	if err != nil {
		t.Fatal(err)
	}
	stateID := manager.StateID()
	command := agent.Command{ID: "unknown-stop", WorkloadID: "missing", Expires: time.Now().UTC().Add(time.Minute)}
	first, err := manager.Stop(context.Background(), command)
	if err == nil || first.Outcome != protocol.Rejected || first.Code != protocol.WorkloadNotFound {
		t.Fatalf("unexpected result: %+v %v", first, err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := OpenStore(directory)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	restored, err := agent.NewManager(agent.Config{NodeID: "node"}, nil, nil, nil, reopened)
	if err != nil {
		t.Fatal(err)
	}
	command.Expires = time.Now().Add(-time.Hour)
	result, err := restored.Stop(context.Background(), command)
	if err == nil || result.Code != protocol.WorkloadNotFound || restored.StateID() != stateID {
		t.Fatalf("lost durable rejection or identity: %+v %v", result, err)
	}
}
