package agent

import (
	"context"
	"errors"
	"reflect"
	"testing"
	"time"
)

func boolValue(value bool) *bool { return &value }
func TestUserRegistryMigratesExistingStateAndPersists(t *testing.T) {
	m, r, store := testManager(t)
	launchRunning(t, m, "existing")
	original := clone(store.state)
	original.Version = 1
	original.Users = nil
	store.state = original
	migrated, err := NewManager(m.config, r, m.catalog, nil, store)
	if err != nil {
		t.Fatal(err)
	}
	users := migrated.Users()
	if len(users) != 1 || users[0].ID != "alice" || users[0].Archived {
		t.Fatalf("wrong migrated users: %+v", users)
	}
	if store.state.Version != 3 || !reflect.DeepEqual(store.state.Workloads, original.Workloads) || !reflect.DeepEqual(store.state.Commands, original.Commands) {
		t.Fatal("migration changed workload ownership or command history")
	}
	if _, err := migrated.CreateUser("bob", "Bob Example"); err != nil {
		t.Fatal(err)
	}
	again, err := NewManager(m.config, r, m.catalog, nil, store)
	if err != nil || len(again.Users()) != 2 {
		t.Fatalf("registry did not survive restart: %v", err)
	}
	store.state = original
	store.failure = errors.New("disk full")
	if _, err := NewManager(m.config, r, m.catalog, nil, store); err == nil {
		t.Fatal("migration accepted without persistence")
	}
	if store.state.Version != 1 {
		t.Fatal("failed migration partially rewrote state")
	}
}
func TestUserArchiveAndDisplayNamePreserveSaveIdentity(t *testing.T) {
	m, _, store := testManager(t)
	launchRunning(t, m, "existing")
	before := clone(m.current("existing"))
	name := "Alice Example"
	u, err := m.UpdateUser("alice", UserUpdate{DisplayName: &name})
	if err != nil || u.ID != "alice" {
		t.Fatalf("rename failed: %+v %v", u, err)
	}
	if !reflect.DeepEqual(before, m.current("existing")) {
		t.Fatal("display name edit changed workload identity")
	}
	if _, err := m.UpdateUser("alice", UserUpdate{Archived: boolValue(true)}); err == nil {
		t.Fatal("archived a running user")
	}
	if _, err := m.Stop(context.Background(), command("stop", "existing")); err != nil {
		t.Fatal(err)
	}
	m.Reconcile(context.Background())
	if _, err := m.UpdateUser("alice", UserUpdate{Archived: boolValue(true)}); err != nil {
		t.Fatal(err)
	}
	if _, err := m.Play(context.Background(), command("archived-launch", "replacement")); err == nil {
		t.Fatal("archived user launched a game")
	}
	if _, exists := store.state.Workloads["replacement"]; exists {
		t.Fatal("archived launch created workload")
	}
	if _, err := m.UpdateUser("alice", UserUpdate{Archived: boolValue(false)}); err != nil {
		t.Fatal(err)
	}
	launchRunning(t, m, "replacement")
	if m.current("replacement").UserID != before.UserID {
		t.Fatal("restore changed save owner")
	}
}
func TestUserValidationAndPersistenceFailure(t *testing.T) {
	m, _, store := testManager(t)
	for _, id := range []string{"", "../escape", "starts with space", "-bad"} {
		if _, err := m.CreateUser(id, "Name"); err == nil {
			t.Fatalf("invalid ID %q accepted", id)
		}
	}
	if _, err := m.CreateUser("alice", "Alice\x1b[31m"); err == nil {
		t.Fatal("control characters accepted")
	}
	if _, err := m.CreateUser("alice", ""); err != nil {
		t.Fatal(err)
	}
	if _, err := m.CreateUser("alice", "Other"); err == nil {
		t.Fatal("duplicate ID overwritten")
	}
	if _, err := m.UpdateUser("missing", UserUpdate{Archived: boolValue(true)}); err == nil {
		t.Fatal("unknown user updated")
	}
	if _, err := m.UpdateUser("alice", UserUpdate{}); err == nil {
		t.Fatal("empty update accepted")
	}
	empty := " "
	if _, err := m.UpdateUser("alice", UserUpdate{DisplayName: &empty}); err == nil {
		t.Fatal("empty display name accepted")
	}
	store.failure = errors.New("disk full")
	if _, err := m.CreateUser("bob", "Bob"); err == nil {
		t.Fatal("accepted user without persistence")
	}
	if len(m.Users()) != 1 {
		t.Fatal("failed create leaked into registry")
	}
}
func TestCLIStylePlayRegistersUserButDoesNotRestoreArchivedUsers(t *testing.T) {
	m, _, _ := testManager(t)
	if _, err := m.Play(context.Background(), command("new-user-play", "new")); err != nil {
		t.Fatal(err)
	}
	if users := m.Users(); len(users) != 1 || users[0].ID != "alice" {
		t.Fatalf("CLI identity not registered: %+v", users)
	}
}
func TestVersionTwoRegistryCannotLoseWorkloadOwners(t *testing.T) {
	m, r, store := testManager(t)
	launchRunning(t, m, "existing")
	delete(store.state.Users, "alice")
	if _, err := NewManager(m.config, r, m.catalog, nil, store); err == nil {
		t.Fatal("missing save owner silently recreated")
	}
}
func TestMigratedUsersKeepEarliestCreation(t *testing.T) {
	m, r, store := testManager(t)
	launchRunning(t, m, "existing")
	state := clone(store.state)
	state.Version = 1
	state.Users = nil
	older := clone(state.Workloads["existing"])
	older.ID = "older"
	older.Created = time.Now().Add(-24 * time.Hour)
	older.State = "stopped"
	state.Workloads[older.ID] = older
	store.state = state
	migrated, err := NewManager(m.config, r, m.catalog, nil, store)
	if err != nil {
		t.Fatal(err)
	}
	if !migrated.Users()[0].Created.Equal(older.Created) {
		t.Fatal("migration did not preserve earliest user observation")
	}
}
