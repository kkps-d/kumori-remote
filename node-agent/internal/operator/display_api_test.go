package operator

import (
	"context"
	"net"
	"net/http"
	"path/filepath"
	"testing"
	"time"

	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
	"github.com/kkps-d/kumori-remote/node-agent/internal/linuxhost"
)

type displayRuntime struct{}

func (displayRuntime) Inventory(context.Context) ([]agent.Container, error)      { return nil, nil }
func (displayRuntime) ResolveImage(context.Context, agent.Entry) (string, error) { return "", nil }
func (displayRuntime) Create(context.Context, agent.Workload) error              { return nil }
func (displayRuntime) Start(context.Context, agent.Workload) error               { return nil }
func (displayRuntime) Ready(context.Context, agent.Workload) (bool, error)       { return true, nil }
func (displayRuntime) Remove(context.Context, agent.Workload) (bool, error)      { return false, nil }

type displayCatalog struct{}

func (displayCatalog) List(context.Context) ([]agent.Entry, error) {
	entry := tuiEntry("openarena")
	entry.Definition.Platform = "Linux"
	entry.Definition.Image = "registry.example.test/kumori/openarena@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
	entry.Definition.Mounts = []agent.Mount{{Purpose: "software", ContainerPath: "/opt/openarena"}, {Purpose: "player", ContainerPath: "/home/player/.openarena"}}
	entry.Storage = agent.SoftwareStorage{Server: "192.168.1.2", Port: "2049", Export: "/openarena/0.8.8", Protocol: "nfs4", Access: "read-only"}
	return []agent.Entry{entry}, nil
}
func TestDisplayOverridesThroughPrivateAPI(t *testing.T) {
	store, err := linuxhost.OpenStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	config := agent.Config{NodeID: "test-node", StartupSeconds: 180, ReconcileSeconds: 2}
	manager, err := agent.NewManager(config, displayRuntime{}, displayCatalog{}, nil, store)
	if err != nil {
		t.Fatal(err)
	}
	manager.Reconcile(context.Background())
	socket := filepath.Join(t.TempDir(), "display.sock")
	listener, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	server := &http.Server{Handler: Handler(manager), ReadHeaderTimeout: time.Second}
	go server.Serve(listener)
	defer server.Close()
	client := NewClient(socket)
	ctx := context.Background()
	width, fps := 1920, 120
	request := NewCommand("custom")
	request.UserID = "alice"
	request.SoftwareID = "openarena"
	request.Display = &agent.DisplayOverrides{Width: &width, FPS: &fps}
	if _, err := client.Play(ctx, request); err != nil {
		t.Fatal(err)
	}
	snapshot, err := client.Snapshot(ctx)
	if err != nil || len(snapshot.Workloads) != 1 {
		t.Fatal("workload missing from status")
	}
	w := snapshot.Workloads[0]
	if w.Display == nil || w.Display.Width != 1920 || w.Display.Height != 720 || w.Display.FPS != 120 || w.Entry.Definition.Launch.Width != 1280 {
		t.Fatalf("effective display or catalog snapshot wrong: %+v", w)
	}
	request = NewCommand("default")
	request.UserID = "bob"
	request.SoftwareID = "openarena"
	if _, err := client.Play(ctx, request); err != nil {
		t.Fatal(err)
	}
	snapshot, _ = client.Snapshot(ctx)
	for _, w := range snapshot.Workloads {
		if w.ID == "default" && w.EffectiveDisplay() != (agent.DisplaySettings{Width: 1280, Height: 720, FPS: 60}) {
			t.Fatal("omitted fields did not use defaults")
		}
	}
	var result agent.Result
	for _, bad := range []map[string]any{{"width": 0}, {"height": -1}, {"fps": 241}, {"fps": 29.5}, {"unknown": 100}} {
		body := map[string]any{"commandId": NewID(), "workloadId": NewID(), "userId": "invalid", "softwareId": "openarena", "expiresAt": time.Now().Add(time.Minute), "display": bad}
		if err := client.request(ctx, "POST", "/v1/play", body, &result); err == nil {
			t.Fatalf("invalid display accepted: %+v", bad)
		}
	}
	if len(manager.Snapshot().Workloads) != 2 {
		t.Fatal("invalid API settings created workloads")
	}
	restored, err := agent.NewManager(config, displayRuntime{}, displayCatalog{}, nil, store)
	if err != nil {
		t.Fatal(err)
	}
	for _, w := range restored.Snapshot().Workloads {
		if w.ID == "custom" && w.EffectiveDisplay() != (agent.DisplaySettings{Width: 1920, Height: 720, FPS: 120}) {
			t.Fatal("persisted effective display changed on restart")
		}
	}
}
