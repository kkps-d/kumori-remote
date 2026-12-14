package server

import (
	"context"
	"encoding/json"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"path/filepath"
	"testing"
	"time"
)

func TestAcceptedAliasUsesExistingOwnedWorkload(t *testing.T) {
	f := setup(t)
	f.account(t, "alice", "save")
	token := f.enroll(t)
	node := startAuthority(t, f, token, filepath.Join(t.TempDir(), "ledger.json"))
	eventually(t, f.ready)
	node.mu.Lock()
	node.holdCommands = true
	node.mu.Unlock()
	player := newBrowser(t, f.http.URL, "alice")
	intent := createLaunch(t, f, player, "alias")
	var command protocol.CommandMessage
	select {
	case command = <-node.received:
	case <-time.After(3 * time.Second):
		t.Fatal("Play not dispatched")
	}
	now := time.Now().UTC()
	user := protocol.User{UserID: "save", DisplayName: "save", CreatedAt: now, UpdatedAt: now}
	workload := protocol.Workload{WorkloadID: "local-game", UserID: "save", SoftwareID: "openarena", SoftwareVersion: "0.8.8", State: "running", Display: protocol.Display{Width: 1920, Height: 1080, FPS: 60}, CreatedAt: now, UpdatedAt: now}
	reused := true
	node.mu.Lock()
	node.state.Users[user.UserID] = user
	node.state.Workloads[workload.WorkloadID] = workload
	node.sequence++
	update := protocol.Update{Header: node.header("update"), Sequence: node.sequence, ObservedAt: now, Users: []protocol.User{user}, Workloads: []protocol.Workload{workload}}
	result := protocol.Result{Header: node.header("result"), CommandID: command.Command.CommandID, Operation: protocol.Play, Outcome: protocol.Accepted, WorkloadID: workload.WorkloadID, Reused: &reused, Display: &workload.Display}
	node.state.Results[result.CommandID] = result
	if err := node.save(); err != nil {
		t.Fatal(err)
	}
	node.mu.Unlock()
	if err := node.write(&update); err != nil {
		t.Fatal(err)
	}
	if err := node.write(&result); err != nil {
		t.Fatal(err)
	}
	eventually(t, func() bool {
		state, _ := f.store.Read(context.Background())
		return state.Intents[intent.ID].ActualWorkloadID == "local-game" && state.Intents[intent.ID].Status == "accepted"
	})
	listed := player.expect(t, "GET", "/api/v1/workloads", "", nil, 200)
	assertPlayerProjection(t, listed)
	var projection struct {
		Workloads []playerWorkload `json:"workloads"`
	}
	if err := json.Unmarshal(listed, &projection); err != nil {
		t.Fatal(err)
	}
	if len(projection.Workloads) != 1 || projection.Workloads[0].ID != intent.ID {
		t.Fatalf("aliased workload did not retain one public identity: %s", listed)
	}
	node.mu.Lock()
	node.holdCommands = false
	node.mu.Unlock()
	response := player.expect(t, "POST", "/api/v1/workloads/"+intent.ID+"/stop", "stop-alias", map[string]any{}, 202)
	assertPlayerProjection(t, response)
	eventually(t, func() bool { return intentStatus(f, intent.ID, "stopped") })
	state, _ := f.store.Read(context.Background())
	if state.Commands[command.Command.CommandID].Result.Display.FPS != 60 {
		t.Fatal("alias did not retain existing display")
	}
}
