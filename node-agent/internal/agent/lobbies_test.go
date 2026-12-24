package agent

import (
	"context"
	"errors"
	"testing"
	"time"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
)

type testLobbyRuntime struct {
	fakeRuntime
	detachError error
	detached    []string
	removed     []string
}

func (*testLobbyRuntime) PrepareLobby(context.Context, string) error { return nil }
func (r *testLobbyRuntime) DetachLobby(_ context.Context, w Workload) error {
	if r.detachError != nil {
		return r.detachError
	}
	r.detached = append(r.detached, w.ID)
	return nil
}
func (r *testLobbyRuntime) RemoveLobby(_ context.Context, id string) error {
	r.removed = append(r.removed, id)
	return nil
}

func TestLobbyMembershipFollowsRemotePlayAndSurvivesInterruptedLeave(t *testing.T) {
	ctx := context.Background()
	runtime := &testLobbyRuntime{fakeRuntime: fakeRuntime{ready: true}}
	store := &memoryStore{}
	config := Config{NodeID: "test-node", StartupSeconds: 180, ReconcileSeconds: 2, LobbyNetwork: &LobbyNetworkConfig{}}
	catalog := fakeCatalog{entries: []Entry{testEntry()}}
	newManager := func() *Manager {
		m, err := NewManager(config, runtime, catalog, nil, store)
		if err != nil {
			t.Fatal(err)
		}
		m.Reconcile(ctx)
		return m
	}
	m := newManager()
	action := func(action, player, name, code, password string) protocol.LobbyReply {
		return m.LobbyRequest(ctx, protocol.LobbyRequest{Action: action, PlayerID: player, Name: name, Code: code, Password: password})
	}
	room := action("create", "alice", "Birchwood", "", "room password")
	if room.Status != 0 || room.Directory.Membership == nil || room.Directory.Membership.Ready ||
		!lobbyCodePattern.MatchString(room.Directory.Membership.Code) {
		t.Fatalf("unexpected room: %+v", room)
	}
	code := room.Directory.Membership.Code
	if reply := action("join", "outsider", "", code, "wrong password"); reply.Status != 403 {
		t.Fatalf("password was not enforced: %+v", reply)
	}
	if reply := action("join", "bob", "", code, "room password"); reply.Status != 0 || reply.Directory.Membership.MemberCount != 2 {
		t.Fatalf("could not join: %+v", reply)
	}
	m.reconcileLobbies(ctx)
	connection, err := m.ActivateConnection("connection")
	if err != nil {
		t.Fatal(err)
	}
	job, err := connection.Command(remotePlay(t, "connection", "test-lobby"))
	if err != nil {
		t.Fatal(err)
	}
	if reply := receive(t, job); reply.Result == nil || reply.Result.Outcome != protocol.Accepted {
		t.Fatalf("remote Play failed: %+v", reply)
	}
	connection.Close()
	for range 3 {
		m.Reconcile(ctx)
	}
	w := m.current("work-test-lobby")
	if w.State != "running" || w.LobbyID == "" {
		t.Fatalf("lobby Play did not bind: %+v", w)
	}
	if reply := action("leave", "alice", "", "", ""); reply.Status != 0 || !reply.Directory.Membership.Leaving {
		t.Fatalf("leave not recorded: %+v", reply)
	}
	runtime.detachError = errors.New("temporary Docker failure")
	m.reconcileLobbies(ctx)
	if !action("list", "alice", "", "", "").Directory.Membership.Leaving || m.current(w.ID).LobbyDetached {
		t.Fatal("departure was acknowledged before runtime detachment")
	}
	m = newManager()
	runtime.detachError = nil
	m.reconcileLobbies(ctx)
	if got := m.current(w.ID); got.State != "running" || !got.LobbyDetached || len(runtime.detached) != 1 || runtime.detached[0] != w.ID {
		t.Fatalf("recovered departure did not preserve workload: %+v", got)
	}
	if action("list", "alice", "", "", "").Directory.Membership != nil {
		t.Fatal("departure was not finalized")
	}
	if reply := action("leave", "bob", "", "", ""); reply.Status != 0 {
		t.Fatalf("leave failed: %+v", reply)
	}
	m.reconcileLobbies(ctx)
	if len(runtime.removed) != 0 {
		t.Fatal("empty room was removed during grace period")
	}
	if err := m.change(func(state *State) error {
		room := state.Lobbies[w.LobbyID]
		room.ExpiresAt = time.Now().Add(-time.Second)
		state.Lobbies[room.ID] = room
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	m.reconcileLobbies(ctx)
	if len(runtime.removed) != 1 || len(action("list", "bob", "", "", "").Directory.Lobbies) != 0 {
		t.Fatal("expired room was not cleaned up")
	}
	if err := validateLobbies(store.state); err != nil {
		t.Fatal(err)
	}
}
