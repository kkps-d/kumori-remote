package linuxhost

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/netip"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
)

const lobbyGate = "/run/kumori-lobby/ready"

func (d *Docker) streamNetworkName() string {
	return "kumori-stream-" + stable(d.Config.NodeID)
}

func (d *Docker) lobbyNetworkName(id string) string {
	return "kumori-lobby-" + stable(d.Config.NodeID, id)
}

type lobbyNetwork struct {
	Driver     string
	Internal   bool
	EnableIPv6 bool
	Labels     map[string]string
	Options    map[string]string
}

func (d *Docker) inspectNetwork(ctx context.Context, name, lobbyID string) (bool, error) {
	ids, err := d.command(ctx, "network", "ls", "--filter", "name=^"+name+"$", "--format", "{{.ID}}")
	if err != nil || strings.TrimSpace(string(ids)) == "" {
		return false, err
	}
	data, err := d.command(ctx, "network", "inspect", name)
	if err != nil {
		return false, err
	}
	var list []lobbyNetwork
	if json.Unmarshal(data, &list) != nil || len(list) != 1 {
		return false, errors.New("invalid lobby network inspection")
	}
	n := list[0]
	if n.Driver != "bridge" || n.Internal || n.EnableIPv6 || n.Labels[labelPrefix+"node"] != d.Config.NodeID || n.Labels[labelPrefix+"lobby"] != lobbyID ||
		lobbyID != "" && (n.Options["com.docker.network.bridge.inhibit_ipv4"] != "true" || n.Options["com.docker.network.bridge.enable_ip_masquerade"] != "false") ||
		lobbyID == "" && (n.Labels[labelPrefix+"purpose"] != "lobby-stream" || n.Options["com.docker.network.bridge.enable_icc"] != "false") {
		return false, errors.New("unexpected lobby network configuration or ownership")
	}
	return true, nil
}

func (d *Docker) ensureLobbyNetwork(ctx context.Context, name, lobbyID string) error {
	exists, err := d.inspectNetwork(ctx, name, lobbyID)
	if err != nil || exists {
		return err
	}
	args := []string{"network", "create", "--driver", "bridge", "--ipv6=false", "--label", labelPrefix + "node=" + d.Config.NodeID}
	if lobbyID == "" {
		args = append(args, "--label", labelPrefix+"purpose=lobby-stream", "--opt", "com.docker.network.bridge.enable_icc=false")
	} else {
		// Preserve same-bridge discovery, then enforce egress in the game namespace.
		args = append(args, "--label", labelPrefix+"lobby="+lobbyID, "--opt", "com.docker.network.bridge.inhibit_ipv4=true", "--opt", "com.docker.network.bridge.enable_ip_masquerade=false")
	}
	_, err = d.command(ctx, append(args, name)...)
	return err
}

func (d *Docker) PrepareLobby(ctx context.Context, id string) error {
	if _, _, err := d.lobbyEndpoints(); err != nil {
		return err
	}
	if _, err := d.command(ctx, "image", "inspect", "--format", "{{.Id}}", d.Config.LobbyNetwork.HelperImage); err != nil {
		return err
	}
	if err := d.ensureLobbyNetwork(ctx, d.streamNetworkName(), ""); err != nil {
		return err
	}
	return d.ensureLobbyNetwork(ctx, d.lobbyNetworkName(id), id)
}

func (d *Docker) RemoveLobby(ctx context.Context, id string) error {
	name := d.lobbyNetworkName(id)
	exists, err := d.inspectNetwork(ctx, name, id)
	if err != nil || !exists {
		return err
	}
	_, err = d.command(ctx, "network", "rm", name)
	return err
}

func (d *Docker) lobbyAttached(ctx context.Context, w agent.Workload) (bool, error) {
	name := d.name(w)
	listed, err := d.command(ctx, "ps", "-aq", "--filter", "name=^/"+name+"$")
	if err != nil || strings.TrimSpace(string(listed)) == "" {
		return false, err
	}
	data, err := d.command(ctx, "container", "inspect", name)
	if err != nil {
		return false, err
	}
	var inspected []inspection
	if json.Unmarshal(data, &inspected) != nil || len(inspected) != 1 ||
		inspected[0].Config.Labels[labelPrefix+"node"] != d.Config.NodeID ||
		inspected[0].Config.Labels[labelPrefix+"workload"] != w.ID ||
		inspected[0].Config.Labels[labelPrefix+"user"] != w.UserID {
		return false, errors.New("unexpected lobby workload ownership")
	}
	_, attached := inspected[0].NetworkSettings.Networks[d.lobbyNetworkName(w.LobbyID)]
	return attached, nil
}

func (d *Docker) DetachLobby(ctx context.Context, w agent.Workload) error {
	attached, err := d.lobbyAttached(ctx, w)
	if err != nil || !attached {
		return err
	}
	name := d.lobbyNetworkName(w.LobbyID)
	exists, err := d.inspectNetwork(ctx, name, w.LobbyID)
	if err != nil {
		return err
	}
	if !exists {
		return errors.New("attached lobby network is missing")
	}
	_, err = d.command(ctx, "network", "disconnect", "--force", name, d.name(w))
	if err != nil {
		return err
	}
	attached, err = d.lobbyAttached(ctx, w)
	if err == nil && attached {
		return errors.New("lobby detachment is not confirmed")
	}
	return err
}

func (d *Docker) lobbyEndpoints() (host, signalingPort string, err error) {
	if d.Config.LobbyNetwork == nil || d.Config.Upstream == nil {
		return "", "", errors.New("lobby networking is not configured")
	}
	endpoint, err := url.Parse(d.Config.Upstream.URL)
	if err != nil || endpoint.Hostname() == "" {
		return "", "", errors.New("invalid lobby signaling endpoint")
	}
	port := endpoint.Port()
	if port == "" {
		port = "443"
		if endpoint.Scheme == "ws" {
			port = "80"
		}
	}
	n, err := strconv.ParseUint(port, 10, 16)
	if err != nil || n == 0 {
		return "", "", errors.New("invalid lobby signaling port")
	}
	return endpoint.Hostname(), port, nil
}

func (d *Docker) createLobbyArgs(ctx context.Context, registration agent.Registration) ([]string, error) {
	host, _, err := d.lobbyEndpoints()
	if err != nil {
		return nil, err
	}
	if registration.Token == "" {
		return nil, errors.New("lobby launch requires registered streaming")
	}
	if err := d.ensureLobbyNetwork(ctx, d.streamNetworkName(), ""); err != nil {
		return nil, err
	}
	return []string{
		"--network", "name=" + d.streamNetworkName() + ",gw-priority=1,driver-opt=com.docker.network.endpoint.ifname=stream0",
		"--tmpfs", "/run/kumori-lobby:mode=0755", "--cap-drop", "NET_RAW",
		"--security-opt", "no-new-privileges",
		"--dns", "127.0.0.1", "--add-host", host + ":" + d.Config.LobbyNetwork.SignalingIP,
	}, nil
}

func (d *Docker) gatedLobbyLaunch(ctx context.Context, w agent.Workload) ([]string, error) {
	format := `{"entrypoint":{{json .Config.Entrypoint}},"command":{{json .Config.Cmd}}}`
	out, err := d.command(ctx, "image", "inspect", "--format", format, w.ImageID)
	if err != nil {
		return nil, err
	}
	var startup struct {
		Entrypoint []string
		Command    []string
	}
	if json.Unmarshal(out, &startup) != nil || len(startup.Command) == 0 {
		return nil, errors.New("lobby runtime image needs a default command")
	}
	const waitForPolicy = `attempt=0; while [ "$attempt" -lt 60 ]; do if [ -f "$1" ]; then shift; exec "$@"; fi; attempt=$((attempt+1)); sleep 1; done; exit 1`
	args := []string{"--entrypoint", "/bin/sh", w.ImageID, "-ec", waitForPolicy, "lobby-startup", lobbyGate}
	args = append(args, startup.Entrypoint...)
	args = append(args, startup.Command...)
	return append(args, w.Entry.Definition.Launch.Arguments...), nil
}

func (d *Docker) finishLobbyStart(ctx context.Context, w agent.Workload) error {
	_, signalPort, err := d.lobbyEndpoints()
	if err != nil {
		return err
	}
	config := d.Config.LobbyNetwork
	turn, err := netip.ParseAddrPort(config.TURNAddress)
	if err != nil {
		return err
	}
	lobby := "0"
	if !w.LobbyDetached {
		name := d.lobbyNetworkName(w.LobbyID)
		if err := d.ensureLobbyNetwork(ctx, name, w.LobbyID); err != nil {
			return err
		}
		if _, err := d.command(ctx, "network", "connect", "--driver-opt", "com.docker.network.endpoint.ifname=lobby0", name, d.name(w)); err != nil {
			return err
		}
		lobby = "1"
	}
	// Only this short-lived helper has network administration privileges.
	_, err = d.run(ctx, 20*time.Second, "run", "--rm", "--pull", "never",
		"--network", "container:"+d.name(w), "--cap-drop", "ALL", "--cap-add", "NET_ADMIN",
		"--security-opt", "no-new-privileges", config.HelperImage,
		config.SignalingIP, signalPort, turn.Addr().String(), strconv.Itoa(int(turn.Port())),
		fmt.Sprintf("%d-%d", config.TURNRelayFirst, config.TURNRelayLast), lobby)
	if err != nil {
		return err
	}
	_, err = d.command(ctx, "exec", "--user", "0", d.name(w), "touch", lobbyGate)
	return err
}
