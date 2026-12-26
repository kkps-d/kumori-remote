package linuxhost

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
)

func runtimeEntry() agent.Entry {
	return agent.Entry{Definition: agent.Definition{ID: "openarena", Version: "0.8.8", Name: "OpenArena", Image: "registry.example.test/kumori/openarena@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", Platform: "Linux", Mounts: []agent.Mount{{Purpose: "software", ContainerPath: "/opt/openarena"}, {Purpose: "player", ContainerPath: "/home/player/.openarena"}}, Launch: agent.LaunchProfile{Width: 1280, Height: 720, FPS: 60}}, Storage: agent.SoftwareStorage{Server: "192.168.1.2", Port: "2049", Export: "/openarena/0.8.8", Protocol: "nfs4", Access: "read-only"}}
}
func gpuFixture(t *testing.T, vendor string) (string, string) {
	t.Helper()
	root := t.TempDir()
	sys := filepath.Join(root, "sys")
	dev := filepath.Join(root, "dev")
	pci := filepath.Join(sys, "bus/pci/devices/0000:01:00.0")
	if err := os.MkdirAll(pci, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(pci, "vendor"), []byte(vendor), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(dev, "dri/by-path"), 0700); err != nil {
		t.Fatal(err)
	}
	for suffix, name := range map[string]string{"-card": "card0", "-render": "renderD128"} {
		path := filepath.Join(dev, "dri", name)
		if err := os.WriteFile(path, nil, 0600); err != nil {
			t.Fatal(err)
		}
		if err := os.Symlink(path, filepath.Join(dev, "dri/by-path", "pci-0000:01:00.0"+suffix)); err != nil {
			t.Fatal(err)
		}
	}
	return sys, dev
}
func TestGPUVendorSetup(t *testing.T) {
	for _, vendor := range []string{"0x1002", "0x10de"} {
		t.Run(vendor, func(t *testing.T) {
			sys, dev := gpuFixture(t, vendor)
			d := Docker{Config: agent.Config{GPUPCI: "0000:01:00.0"}, SysRoot: sys, DevRoot: dev, Execute: func(context.Context, string, ...string) ([]byte, error) { return []byte("GPU-1234-abcd\n"), nil }}
			args, info, err := d.gpu(context.Background())
			if err != nil || !info.Ready {
				t.Fatalf("%+v %v", info, err)
			}
			joined := strings.Join(args, " ")
			if !strings.Contains(joined, "--group-add") {
				t.Fatal("missing device groups")
			}
			if vendor == "0x1002" && !strings.Contains(joined, "renderD128") {
				t.Fatal("missing AMD render device")
			}
			if vendor == "0x10de" && !strings.Contains(joined, "nvidia.com/gpu=GPU-1234-abcd") {
				t.Fatal("missing NVIDIA CDI device")
			}
		})
	}
}
func TestCreateUsesReadOnlySoftwareAndStablePlayerVolume(t *testing.T) {
	sys, dev := gpuFixture(t, "0x1002")
	calls := [][]string{}
	d := Docker{Config: agent.Config{VirtualGamepad: disabledGamepad(), NodeID: "node", GPUPCI: "0000:01:00.0", StopSeconds: 15}, SysRoot: sys, DevRoot: dev, Execute: func(_ context.Context, name string, args ...string) ([]byte, error) {
		if name != "docker" {
			return nil, fmt.Errorf("unexpected command")
		}
		calls = append(calls, append([]string{}, args...))
		if len(args) > 2 && args[0] == "inspect" && args[1] == "--format" {
			return []byte("0"), nil
		}
		return nil, nil
	}}
	w := agent.Workload{Display: &agent.DisplaySettings{Width: 1920, Height: 1080, FPS: 120}, ID: "first", UserID: "alice", Entry: runtimeEntry(), ImageID: "sha256:fixed"}
	if err := d.Create(context.Background(), w); err != nil {
		t.Fatal(err)
	}
	created := calls[len(calls)-1]
	joined := strings.Join(created, " ")
	for _, required := range []string{"127.0.0.1::8080/tcp", "dst=/opt/openarena,readonly,volume-nocopy", "dst=/home/player/.openarena,volume-nocopy", "--pull never", "--device", "DISPLAY_WIDTH=1920", "DISPLAY_HEIGHT=1080", "DISPLAY_FPS=120", "KUMORI_VIRTUAL_GAMEPAD=0"} {
		if !strings.Contains(joined, required) {
			t.Fatalf("missing %s in %s", required, joined)
		}
	}
	for _, forbidden := range []string{"--memory", "--cpus", "--privileged", "--network host", "--restart", "--rm", "--device-cgroup-rule", "/dev/kumori-gamepad", "VIRTUAL_GAMEPAD_PROFILE=", "/run/kumori/ca-bundle.crt", "SSL_CERT_FILE="} {
		if strings.Contains(joined, forbidden) {
			t.Fatalf("unexpected %s", forbidden)
		}
	}
	next := w
	next.ID = "second"
	next.Entry.Definition.Version = "newer"
	if d.playerVolume(w) != d.playerVolume(next) {
		t.Fatal("player data changes across launches or versions")
	}
	next.UserID = "bob"
	if d.playerVolume(w) == d.playerVolume(next) {
		t.Fatal("users share player volume")
	}
}
func TestCreateMountsRuntimeCABundleForRegisteredWorkload(t *testing.T) {
	sys, dev := gpuFixture(t, "0x1002")
	stateDir := t.TempDir()
	caBundle := filepath.Join(stateDir, "ca-bundle.crt")
	if err := os.WriteFile(caBundle, []byte("-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----\n"), 0644); err != nil {
		t.Fatal(err)
	}
	calls := [][]string{}
	d := Docker{
		Config: agent.Config{
			VirtualGamepad: disabledGamepad(),
			NodeID:         "node",
			StateDir:       stateDir,
			GPUPCI:         "0000:01:00.0",
			StopSeconds:    15,
			Upstream:       &agent.UpstreamConfig{CABundleFile: caBundle},
		},
		SysRoot: sys,
		DevRoot: dev,
		Execute: func(_ context.Context, _ string, args ...string) ([]byte, error) {
			calls = append(calls, append([]string{}, args...))
			if len(args) > 2 && args[0] == "inspect" && args[1] == "--format" {
				return []byte("0"), nil
			}
			return nil, nil
		},
	}
	entry := runtimeEntry()
	entry.Definition.Launch.Environment = map[string]string{"SSL_CERT_FILE": "/tmp/override.crt"}
	w := agent.Workload{ID: "ca-test", UserID: "alice", Entry: entry, ImageID: "sha256:fixed"}
	reg := agent.Registration{URL: "wss://front-desk.example.test/api/agents/connect/test", Token: strings.Repeat("a", 64)}
	if err := d.CreateWithRegistration(context.Background(), w, reg); err != nil {
		t.Fatal(err)
	}
	joined := strings.Join(calls[len(calls)-1], " ")
	for _, required := range []string{
		"type=bind,src=" + caBundle + ",dst=/run/kumori/ca-bundle.crt,readonly",
		"SSL_CERT_FILE=/run/kumori/ca-bundle.crt",
	} {
		if !strings.Contains(joined, required) {
			t.Fatalf("missing %s in %s", required, joined)
		}
	}
	if strings.Contains(joined, "/tmp/override.crt") {
		t.Fatalf("catalog environment overrode SSL_CERT_FILE: %s", joined)
	}
	d.Config.Upstream.CABundleFile = filepath.Join(stateDir, "missing.crt")
	if err := d.CreateWithRegistration(context.Background(), w, reg); err == nil {
		t.Fatal("expected error when ca_bundle_file is missing")
	}
}
func TestOwnedHelperDoesNotLookLikeGameContainer(t *testing.T) {
	d := Docker{Config: agent.Config{NodeID: "node"}, Execute: func(_ context.Context, _ string, args ...string) ([]byte, error) {
		if args[0] == "ps" {
			return []byte("helper-id"), nil
		}
		return []byte(`[{"Config":{"Labels":{"io.kumori.node-agent.workload":"work","io.kumori.node-agent.helper":"true"}},"State":{"Status":"exited","ExitCode":0}}]`), nil
	}}
	containers, err := d.Inventory(context.Background())
	if err != nil || len(containers) != 1 || !containers[0].Auxiliary {
		t.Fatalf("%+v %v", containers, err)
	}
}
func TestStoreDurabilityAndExclusiveOwnership(t *testing.T) {
	directory := t.TempDir()
	store, err := OpenStore(directory)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := OpenStore(directory); err == nil {
		t.Fatal("two daemons share a state directory")
	}
	state := agent.State{Version: 1, NodeID: "test", Workloads: map[string]agent.Workload{}, Commands: map[string]agent.Result{}}
	if err := store.Save(state); err != nil {
		t.Fatal(err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err = OpenStore(directory)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	loaded, err := store.Load()
	if err != nil || !reflect.DeepEqual(state, loaded) {
		t.Fatalf("state lost: %+v %v", loaded, err)
	}
	info, _ := os.Stat(filepath.Join(directory, "state.json"))
	if info.Mode().Perm() != 0600 {
		t.Fatal("state is not private")
	}
	if err := os.WriteFile(filepath.Join(directory, "state.json"), []byte("broken"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := store.Load(); err == nil {
		t.Fatal("corrupt state ignored")
	}
}
func TestHostCountersAndUnavailableGPU(t *testing.T) {
	total, idle, err := parseCPU("cpu  10 5 20 100 10 1 2 3 99 99\n")
	if err != nil || total != 151 || idle != 110 {
		t.Fatalf("%d %d %v", total, idle, err)
	}
	memory, available, err := parseMemory("MemTotal: 100 kB\nMemAvailable: 40 kB\n")
	if err != nil || *memory != 102400 || *available != 40960 {
		t.Fatal("incorrect memory units")
	}
	if _, _, err := parseMemory("MemTotal: 100 kB"); err == nil {
		t.Fatal("missing available RAM reported as zero")
	}
	gpu := gpuCounters(context.Background(), func(context.Context, string, ...string) ([]byte, error) { return nil, errors.New("unsupported") }, t.TempDir(), "0000:01:00.0", "NVIDIA")
	if gpu.Utilization != nil || gpu.MemoryTotal != nil || gpu.Error == "" {
		t.Fatal("missing counters reported as zero")
	}
	sys, _ := gpuFixture(t, "0x1002")
	base := filepath.Join(sys, "bus/pci/devices/0000:01:00.0")
	for name, value := range map[string]string{"gpu_busy_percent": "42", "mem_info_vram_total": "8192", "mem_info_vram_used": "2048"} {
		if err := os.WriteFile(filepath.Join(base, name), []byte(value), 0600); err != nil {
			t.Fatal(err)
		}
	}
	gpu = gpuCounters(context.Background(), nil, sys, "0000:01:00.0", "AMD")
	if gpu.Utilization == nil || *gpu.Utilization != 42 || *gpu.MemoryUsed != 2048 {
		t.Fatalf("bad AMD counters: %+v", gpu)
	}
}
func TestRemoveRefusesUnownedContainer(t *testing.T) {
	d := Docker{Config: agent.Config{NodeID: "node"}, Execute: func(_ context.Context, _ string, args ...string) ([]byte, error) {
		if args[0] == "ps" {
			return []byte("other"), nil
		}
		if args[0] == "inspect" {
			return json.Marshal([]inspection{{}})
		}
		t.Fatal("attempted removal of unowned container")
		return nil, nil
	}}
	if _, err := d.Remove(context.Background(), agent.Workload{ID: "work"}); err == nil {
		t.Fatal("ownership check absent")
	}
}

func TestStreamerEnvironmentFileIsPrivateAndRemoved(t *testing.T) {
	for _, createFails := range []bool{false, true} {
		t.Run(fmt.Sprint(createFails), func(t *testing.T) {
			sys, dev := gpuFixture(t, "0x1002")
			token := strings.Repeat("a", 64)
			environmentPath := ""
			privateDirectory := t.TempDir()
			d := Docker{Config: agent.Config{VirtualGamepad: disabledGamepad(), NodeID: "node", GPUPCI: "0000:01:00.0", StateDir: privateDirectory}, SysRoot: sys, DevRoot: dev, Execute: func(_ context.Context, _ string, args ...string) ([]byte, error) {
				if len(args) > 1 && args[0] == "container" && args[1] == "create" && !strings.HasSuffix(args[3], "-prepare") {
					joined := strings.Join(args, " ")
					if strings.Contains(joined, "--publish") || !strings.Contains(joined, "CONTAINERZ_AGENT_BIND_ADDRESS=127.0.0.1") {
						t.Fatal("registered workload exposes direct HTTP", joined)
					}
				}
				for i, arg := range args {
					if strings.Contains(arg, token) {
						t.Fatal("token in process arguments")
					}
					if arg != "--env-file" {
						continue
					}
					environmentPath = args[i+1]
					if filepath.Dir(environmentPath) != privateDirectory {
						t.Fatal("private environment outside state directory")
					}
					info, err := os.Stat(environmentPath)
					if err != nil || info.Mode().Perm() != 0600 {
						t.Fatal("environment file not private")
					}
					data, err := os.ReadFile(environmentPath)
					if err != nil || !strings.Contains(string(data), "GAME_STREAM_LAUNCH_TOKEN="+token) {
						t.Fatal("credential missing")
					}
					if createFails {
						return nil, fmt.Errorf("runtime echoed %s", token)
					}
				}
				if len(args) > 2 && args[0] == "inspect" && args[1] == "--format" {
					return []byte("0"), nil
				}
				return nil, nil
			}}
			w := agent.Workload{ID: "private", UserID: "alice", Entry: runtimeEntry(), ImageID: "sha256:fixed"}
			err := d.CreateWithRegistration(context.Background(), w, agent.Registration{URL: "wss://example.test/api/agents/connect/private", Token: token})
			if createFails && (err == nil || strings.Contains(err.Error(), token)) {
				t.Fatal("create error exposed credential")
			}
			if !createFails && err != nil {
				t.Fatal(err)
			}
			if environmentPath == "" {
				t.Fatal("no environment file used")
			}
			if _, err := os.Stat(environmentPath); !os.IsNotExist(err) {
				t.Fatal("environment file retained")
			}
		})
	}
}

func TestPullUsesPrivateHostBoundDockerCredentials(t *testing.T) {
	directory := t.TempDir()
	credentials := filepath.Join(directory, "credentials.json")
	if err := os.WriteFile(credentials, []byte(`{"username":"node","password":"secret"}`), 0600); err != nil {
		t.Fatal(err)
	}
	var temporaryConfig string
	docker := &Docker{Config: agent.Config{RegistryHost: "registry.example.test", RegistryCredentialsFile: credentials, PreparationSeconds: 3600}}
	docker.Execute = func(ctx context.Context, name string, args ...string) ([]byte, error) {
		if name != "docker" || len(args) != 6 || args[0] != "--config" || args[2] != "pull" {
			t.Fatalf("unexpected pull command: %v %v", name, args)
		}
		temporaryConfig = filepath.Join(args[1], "config.json")
		data, err := os.ReadFile(temporaryConfig)
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(data), `"registry.example.test"`) || strings.Contains(strings.Join(args, " "), "secret") {
			t.Fatal("credential scope or argv")
		}
		return nil, nil
	}
	if err := docker.PullImage(context.Background(), runtimeEntry()); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(temporaryConfig); !os.IsNotExist(err) {
		t.Fatal("temporary credentials retained")
	}
	bad := runtimeEntry()
	bad.Definition.Image = strings.Replace(bad.Definition.Image, "registry.example.test", "evil.example", 1)
	if docker.PullImage(context.Background(), bad) == nil {
		t.Fatal("untrusted pull accepted")
	}
}

func TestNVIDIAQueriesHaveIndependentDeadlines(t *testing.T) {
	sys, dev := gpuFixture(t, "0x10de")
	execute := func(ctx context.Context, _ string, _ ...string) ([]byte, error) {
		deadline, ok := ctx.Deadline()
		if !ok || time.Until(deadline) > 3*time.Second {
			t.Error("GPU query has no short deadline")
		}
		return nil, errors.New("unavailable")
	}
	d := Docker{Config: agent.Config{GPUPCI: "0000:01:00.0"}, SysRoot: sys, DevRoot: dev, Execute: execute}
	if _, _, err := d.gpu(context.Background()); err == nil {
		t.Fatal("failed GPU query accepted")
	}
	if info := gpuCounters(context.Background(), execute, sys, "0000:01:00.0", "NVIDIA"); info.Error == "" {
		t.Fatal("failed counters accepted")
	}
}

func TestContainerCreateUsesExtendedTimeout(t *testing.T) {
	sys, dev := gpuFixture(t, "0x1002")
	createChecks := 0
	d := Docker{Config: agent.Config{VirtualGamepad: disabledGamepad(), NodeID: "node", GPUPCI: "0000:01:00.0", StopSeconds: 15}, SysRoot: sys, DevRoot: dev, Execute: func(ctx context.Context, _ string, args ...string) ([]byte, error) {
		isCreate := len(args) >= 2 && args[0] == "container" && args[1] == "create"
		isProbeRun := len(args) >= 1 && args[0] == "run"
		if isCreate || isProbeRun {
			createChecks++
			deadline, ok := ctx.Deadline()
			if !ok || time.Until(deadline) < 45*time.Second {
				t.Errorf("command %v has too short deadline: ok=%v remaining=%v", args[:2], ok, time.Until(deadline))
			}
		}
		if len(args) > 2 && args[0] == "inspect" && args[1] == "--format" {
			return []byte("0"), nil
		}
		return nil, nil
	}}
	w := agent.Workload{ID: "first", UserID: "alice", Entry: runtimeEntry(), ImageID: "sha256:fixed"}
	if err := d.Create(context.Background(), w); err != nil {
		t.Fatal(err)
	}
	if createChecks != 3 {
		t.Fatalf("expected 3 create/run commands, saw %d", createChecks)
	}
}

func disabledGamepad() *bool { enabled := false; return &enabled }
