package operator

import (
	"context"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
	"github.com/kkps-d/kumori-remote/node-agent/internal/linuxhost"
)

func TestUserAPIOverPrivateSocket(t *testing.T) {
	store, err := linuxhost.OpenStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	manager, err := agent.NewManager(agent.Config{NodeID: "test-node"}, nil, nil, nil, store)
	if err != nil {
		t.Fatal(err)
	}
	socket := filepath.Join(t.TempDir(), "users.sock")
	listener, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(socket, 0600); err != nil {
		t.Fatal(err)
	}
	server := &http.Server{Handler: Handler(manager), ReadHeaderTimeout: time.Second}
	go server.Serve(listener)
	defer server.Close()
	client := NewClient(socket)
	ctx := context.Background()
	created, err := client.CreateUser(ctx, "alice", "Alice")
	if err != nil || created.ID != "alice" {
		t.Fatalf("create failed: %+v %v", created, err)
	}
	name := "Alice Example"
	updated, err := client.UpdateUser(ctx, "alice", agent.UserUpdate{DisplayName: &name})
	if err != nil || updated.ID != "alice" || updated.DisplayName != name {
		t.Fatalf("edit failed: %+v %v", updated, err)
	}
	archived := true
	if _, err := client.UpdateUser(ctx, "alice", agent.UserUpdate{Archived: &archived}); err != nil {
		t.Fatal(err)
	}
	users, err := client.Users(ctx)
	if err != nil || len(users) != 1 || !users[0].Archived {
		t.Fatalf("list failed: %+v %v", users, err)
	}
	snapshot, err := client.Snapshot(ctx)
	if err != nil || len(snapshot.Users) != 1 || snapshot.Users[0].ID != "alice" {
		t.Fatal("snapshot omitted registry")
	}
	var result agent.User
	err = client.request(ctx, "PATCH", "/v1/users/alice", map[string]any{"userId": "replacement"}, &result)
	if err == nil || !strings.Contains(err.Error(), "unknown field") {
		t.Fatal("API accepted an ID rename")
	}
	err = client.request(ctx, "POST", "/v1/users", map[string]string{"userId": "../escape"}, &result)
	if err == nil {
		t.Fatal("API accepted unsafe ID")
	}
	archived = false
	if _, err := client.UpdateUser(ctx, "alice", agent.UserUpdate{Archived: &archived}); err != nil {
		t.Fatal(err)
	}
	restarted, err := agent.NewManager(agent.Config{NodeID: "test-node"}, nil, nil, nil, store)
	if err != nil || len(restarted.Users()) != 1 || restarted.Users()[0].Archived {
		t.Fatal("restore did not persist")
	}
}
