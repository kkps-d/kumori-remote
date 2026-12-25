package linuxhost

import (
	"context"
	"errors"
	"slices"
	"testing"

	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
)

func TestLobbyStartupWaitsForNetworkPolicy(t *testing.T) {
	ctx := context.Background()
	workload := agent.Workload{ID: "test-workload", LobbyID: "test-room", ImageID: "sha256:fixed", Entry: runtimeEntry()}
	workload.Entry.Definition.Launch.Arguments = []string{"+map", "oa_dm1"}
	for _, helperFails := range []bool{false, true} {
		var operations []string
		d := Docker{
			Config: agent.Config{
				NodeID:       "test-node",
				Upstream:     &agent.UpstreamConfig{URL: "wss://example.test/api/v1/authority/connect"},
				LobbyNetwork: &agent.LobbyNetworkConfig{HelperImage: "helper:local", SignalingIP: "192.0.2.1", TURNAddress: "192.0.2.2:3478", TURNRelayFirst: 49160, TURNRelayLast: 49200},
			},
			Execute: func(_ context.Context, _ string, args ...string) ([]byte, error) {
				if args[0] == "image" {
					return []byte(`{"entrypoint":["/usr/bin/tini","--","/entrypoint"],"command":["start-openarena"]}`), nil
				}
				op := args[0]
				if op == "network" {
					op += " " + args[1]
				}
				operations = append(operations, op)
				if op == "run" && helperFails {
					return nil, errors.New("test helper failure")
				}
				return nil, nil
			},
		}
		args, err := d.gatedLobbyLaunch(ctx, workload)
		if err != nil {
			t.Fatal(err)
		}
		if len(args) < 5 || !slices.Equal(args[:4], []string{"--entrypoint", "/bin/sh", workload.ImageID, "-ec"}) ||
			!slices.Equal(args[5:], []string{"lobby-startup", lobbyGate, "/usr/bin/tini", "--", "/entrypoint", "start-openarena", "+map", "oa_dm1"}) {
			t.Fatalf("launch must gate the original entrypoint, command, and arguments: %q", args)
		}
		err = d.Start(ctx, workload)
		want := []string{"start", "network ls", "network create", "network connect", "run"}
		if !helperFails {
			want = append(want, "exec")
		}
		if (err != nil) != helperFails || !slices.Equal(operations, want) {
			t.Fatalf("unexpected helper/gate sequence: %v, error %v", operations, err)
		}
	}
}
