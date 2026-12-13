package operator

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestPrivateSocketClientAndShutdown(t *testing.T) {
	directory := t.TempDir()
	socket := filepath.Join(directory, "agent.sock")
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	go func() {
		done <- Serve(ctx, socket, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/v1/status" {
				t.Error("unexpected client path")
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"nodeId": "test"})
		}))
	}()
	client := NewClient(socket)
	deadline := time.Now().Add(3 * time.Second)
	for {
		s, err := client.Snapshot(ctx)
		if err == nil {
			if s.NodeID != "test" {
				t.Fatal("wrong response")
			}
			break
		}
		if time.Now().After(deadline) {
			t.Fatal(err)
		}
		time.Sleep(10 * time.Millisecond)
	}
	details, err := os.Stat(socket)
	if err != nil || details.Mode().Perm() != 0600 {
		t.Fatal("management socket not private")
	}
	cancel()
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	if _, err := os.Lstat(socket); !os.IsNotExist(err) {
		t.Fatal("socket not removed")
	}
}
