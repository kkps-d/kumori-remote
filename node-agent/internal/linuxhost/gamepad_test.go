package linuxhost

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
)

func gamepadFixture(t *testing.T, dev string) string {
	t.Helper()
	for _, name := range []string{"uinput", "uhid"} {
		if err := os.Symlink("/dev/null", filepath.Join(dev, name)); err != nil {
			t.Fatal(err)
		}
	}
	proc := t.TempDir()
	if err := os.WriteFile(filepath.Join(proc, "devices"), []byte("Character devices:\n 13 input\n 242 hidraw\nBlock devices:\n 8 sd\n"), 0600); err != nil {
		t.Fatal(err)
	}
	return proc
}

func TestGamepadProvisioning(t *testing.T) {
	for _, supported := range []bool{true, false} {
		t.Run(map[bool]string{true: "supported", false: "unsupported"}[supported], func(t *testing.T) {
			sys, dev := gpuFixture(t, "0x1002")
			var created string
			d := Docker{Config: agent.Config{NodeID: "node", GPUPCI: "0000:01:00.0"}, SysRoot: sys, DevRoot: dev, ProcRoot: gamepadFixture(t, dev)}
			d.Execute = func(_ context.Context, _ string, args ...string) ([]byte, error) {
				if args[0] == "image" {
					if supported {
						return []byte("1\n"), nil
					}
					return []byte("<no value>"), nil
				}
				if args[0] == "inspect" {
					return []byte("0"), nil
				}
				if args[0] == "container" && args[1] == "create" {
					created = strings.Join(args, " ")
				}
				return nil, nil
			}
			w := agent.Workload{ID: "test", ImageID: "sha256:test", Entry: runtimeEntry()}
			w.Entry.Definition.Launch.Environment = map[string]string{"KUMORI_VIRTUAL_GAMEPAD": "0", "VIRTUAL_GAMEPAD_PORT": "9999"}
			err := d.Create(context.Background(), w)
			if !supported {
				if err == nil || !strings.Contains(err.Error(), "lacks virtual gamepad") || created != "" {
					t.Fatalf("unexpected result: %v %s", err, created)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if strings.Contains(created, "9999") {
				t.Fatal("catalog controller port override reached the container")
			}
			for _, want := range []string{"--security-opt no-new-privileges", dev + "/uinput:/dev/kumori-gamepad/uinput:rw", dev + "/uhid:/dev/kumori-gamepad/uhid:rw", "c 13:* rwm", "c 242:* rwm", "KUMORI_VIRTUAL_GAMEPAD=1", "VIRTUAL_GAMEPAD_PROFILE=xbox360", "KUMORI_GAMEPAD_PORT=8081", "--env VIRTUAL_GAMEPAD_PORT=8081"} {
				if !strings.Contains(created, want) {
					t.Fatalf("missing %s: %s", want, created)
				}
			}
		})
	}
}

func TestGamepadHostFailures(t *testing.T) {
	for _, missing := range []string{"uinput", "uhid", "hidraw", "regular-file"} {
		t.Run(missing, func(t *testing.T) {
			dev := t.TempDir()
			proc := gamepadFixture(t, dev)
			switch missing {
			case "hidraw":
				os.WriteFile(filepath.Join(proc, "devices"), []byte("Block devices:\n242 hidraw\n"), 0600)
			case "regular-file":
				os.Remove(filepath.Join(dev, "uinput"))
				os.WriteFile(filepath.Join(dev, "uinput"), nil, 0600)
			default:
				os.Remove(filepath.Join(dev, missing))
			}
			d := Docker{DevRoot: dev, ProcRoot: proc}
			if _, err := d.gamepad(); err == nil {
				t.Fatal("missing prerequisite accepted")
			}
			d.Config.VirtualGamepad = disabledGamepad()
			if args, err := d.gamepad(); err != nil || len(args) != 0 {
				t.Fatalf("disabled provisioning: %v %v", args, err)
			}
		})
	}
}

func TestGamepadHealthCheck(t *testing.T) {
	dev := t.TempDir()
	proc := gamepadFixture(t, dev)
	d := &Docker{DevRoot: dev, ProcRoot: proc, Execute: func(context.Context, string, ...string) ([]byte, error) { return []byte(`{}`), nil }}
	monitor := HostMonitor{Docker: d}
	report := monitor.Sample(context.Background())
	if !report.Checks["virtualGamepad"].Ready {
		t.Fatalf("healthy devices: %+v", report.Checks["virtualGamepad"])
	}
	if err := os.Remove(filepath.Join(dev, "uhid")); err != nil {
		t.Fatal(err)
	}
	report = monitor.Sample(context.Background())
	if report.Checks["virtualGamepad"].Ready || !strings.Contains(report.Checks["virtualGamepad"].Reason, "uhid") {
		t.Fatalf("missing device: %+v", report.Checks["virtualGamepad"])
	}
	d.Config.VirtualGamepad = disabledGamepad()
	if _, present := monitor.Sample(context.Background()).Checks["virtualGamepad"]; present {
		t.Fatal("disabled controller health check present")
	}
}

func TestGamepadLobbyLaunch(t *testing.T) {
	sys, dev := gpuFixture(t, "0x1002")
	var created string
	d := Docker{Config: agent.Config{NodeID: "node", GPUPCI: "0000:01:00.0", StateDir: t.TempDir(), Upstream: &agent.UpstreamConfig{URL: "wss://example.test/api/v1/authority/connect"}, LobbyNetwork: &agent.LobbyNetworkConfig{HelperImage: "helper:local", SignalingIP: "192.0.2.1", TURNAddress: "192.0.2.2:3478", TURNRelayFirst: 49160, TURNRelayLast: 49200}}, SysRoot: sys, DevRoot: dev, ProcRoot: gamepadFixture(t, dev)}
	d.Execute = func(_ context.Context, _ string, args ...string) ([]byte, error) {
		joined := strings.Join(args, " ")
		if args[0] == "image" {
			if strings.Contains(joined, "io.kumori.virtual-gamepad") {
				return []byte("1"), nil
			}
			return []byte(`{"entrypoint":["/usr/bin/tini","--","/usr/local/bin/entrypoint.sh"],"command":["start-streamer"]}`), nil
		}
		if args[0] == "inspect" {
			return []byte("0"), nil
		}
		if args[0] == "container" && args[1] == "create" {
			created = joined
		}
		return nil, nil
	}
	w := agent.Workload{ID: "test", LobbyID: "room", ImageID: "sha256:test", Entry: runtimeEntry()}
	if err := d.CreateWithRegistration(context.Background(), w, agent.Registration{URL: "wss://example.test/api/agents/connect/test", Token: strings.Repeat("a", 64)}); err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"KUMORI_VIRTUAL_GAMEPAD=1", "/dev/kumori-gamepad/uhid:rw", "--entrypoint /bin/sh", "/usr/bin/tini -- /usr/local/bin/entrypoint.sh start-streamer"} {
		if !strings.Contains(created, want) {
			t.Fatalf("lobby missing %s: %s", want, created)
		}
	}
	if strings.Contains(created, "--publish") {
		t.Fatal("registered lobby published a port")
	}
}
