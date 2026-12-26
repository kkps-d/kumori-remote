package linuxhost

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
)

const (
	labelPrefix            = "io.kumori.node-agent."
	containerCreateTimeout = 60 * time.Second
)

type RunFunc func(context.Context, string, ...string) ([]byte, error)

func Run(ctx context.Context, name string, args ...string) ([]byte, error) {
	command := exec.CommandContext(ctx, name, args...)
	var stdout, stderr bytes.Buffer
	command.Stdout = &stdout
	command.Stderr = &stderr
	if err := command.Run(); err != nil {
		message := strings.TrimSpace(stderr.String())
		if len(message) > 1500 {
			message = message[:1500]
		}
		return nil, fmt.Errorf("%s failed: %w: %s", name, err, message)
	}
	return stdout.Bytes(), nil
}

type Docker struct {
	Config   agent.Config
	Execute  RunFunc
	SysRoot  string
	DevRoot  string
	ProcRoot string
}

func (d *Docker) run(ctx context.Context, timeout time.Duration, args ...string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	return d.Execute(ctx, "docker", args...)
}
func (d *Docker) command(ctx context.Context, args ...string) ([]byte, error) {
	return d.run(ctx, 15*time.Second, args...)
}
func stable(parts ...string) string {
	sum := sha256.Sum256([]byte(strings.Join(parts, "\x00")))
	return hex.EncodeToString(sum[:16])
}
func (d *Docker) name(w agent.Workload) string { return "kumori-" + stable(d.Config.NodeID, w.ID) }
func (d *Docker) playerVolume(w agent.Workload) string {
	return "kumori-player-" + stable(d.Config.NodeID, w.UserID, w.Entry.Definition.ID)
}
func (d *Docker) softwareVolume(w agent.Workload) string {
	s := w.Entry.Storage
	return "kumori-software-" + stable(d.Config.NodeID, s.Server, s.Port, s.Export)
}
func (d *Docker) labels(w agent.Workload) []string {
	return []string{"--label", labelPrefix + "node=" + d.Config.NodeID, "--label", labelPrefix + "workload=" + w.ID, "--label", labelPrefix + "user=" + w.UserID, "--label", labelPrefix + "software=" + w.Entry.Definition.ID, "--label", labelPrefix + "version=" + w.Entry.Definition.Version}
}

type inspection struct {
	ID     string
	Config struct {
		Labels map[string]string
		Cmd    []string
	}
	State struct {
		Running   bool
		Status    string
		ExitCode  int
		OOMKilled bool
	}
	Mounts []struct {
		Destination string
		RW          bool
	}
	NetworkSettings struct {
		Networks map[string]json.RawMessage
		Ports    map[string][]struct {
			HostIP   string
			HostPort string
		}
	}
}

func (d *Docker) Inventory(ctx context.Context) ([]agent.Container, error) {
	out, err := d.command(ctx, "ps", "-aq", "--filter", "label="+labelPrefix+"node="+d.Config.NodeID)
	if err != nil {
		return nil, err
	}
	ids := strings.Fields(string(out))
	containers := []agent.Container{}
	if len(ids) == 0 {
		return containers, nil
	}
	args := append([]string{"container", "inspect"}, ids...)
	out, err = d.command(ctx, args...)
	if err != nil {
		return nil, err
	}
	var details []inspection
	if err := json.Unmarshal(out, &details); err != nil {
		return nil, err
	}
	for _, item := range details {
		labels := item.Config.Labels
		code := item.State.ExitCode
		if item.State.Status == "created" {
			code = -1
		}
		endpoint := ""
		for _, binding := range item.NetworkSettings.Ports["8080/tcp"] {
			if binding.HostIP == "127.0.0.1" {
				endpoint = "http://127.0.0.1:" + binding.HostPort
			}
		}
		containers = append(containers, agent.Container{Auxiliary: labels[labelPrefix+"helper"] == "true", WorkloadID: labels[labelPrefix+"workload"], UserID: labels[labelPrefix+"user"], SoftwareID: labels[labelPrefix+"software"], Version: labels[labelPrefix+"version"], Running: item.State.Running, ExitCode: code, AgentURL: endpoint})
	}
	return containers, nil
}
func (d *Docker) ResolveImage(ctx context.Context, e agent.Entry) (string, error) {
	if err := agent.ValidateEntry(e); err != nil {
		return "", err
	}
	if _, _, err := d.gpu(ctx); err != nil {
		return "", err
	}
	out, err := d.command(ctx, "image", "inspect", "--format", "{{.Id}} {{.Os}} {{.Architecture}}", e.Definition.Image)
	if err != nil {
		return "", fmt.Errorf("prepared local runtime image unavailable: %w", err)
	}
	fields := strings.Fields(string(out))
	if len(fields) != 3 || !strings.HasPrefix(fields[0], "sha256:") || fields[1] != "linux" || fields[2] != "amd64" {
		return "", fmt.Errorf("expected a local Linux amd64 runtime image")
	}
	return fields[0], nil
}

type volumeDetails struct {
	Name    string
	Driver  string
	Labels  map[string]string
	Options map[string]string
}

func (d *Docker) ensureVolume(ctx context.Context, name string, labels, options map[string]string) error {
	names, err := d.command(ctx, "volume", "ls", "--format", "{{.Name}}")
	if err != nil {
		return err
	}
	exists := false
	for _, n := range strings.Fields(string(names)) {
		if n == name {
			exists = true
		}
	}
	if exists {
		out, err := d.command(ctx, "volume", "inspect", name)
		if err != nil {
			return err
		}
		var volumes []volumeDetails
		if err := json.Unmarshal(out, &volumes); err != nil {
			return err
		}
		if len(volumes) != 1 || volumes[0].Driver != "local" {
			return fmt.Errorf("volume %s has unexpected driver", name)
		}
		for k, v := range labels {
			if volumes[0].Labels[k] != v {
				return fmt.Errorf("volume %s ownership does not match", name)
			}
		}
		if len(volumes[0].Options) != len(options) {
			return fmt.Errorf("volume %s mount options do not match", name)
		}
		for k, v := range options {
			if volumes[0].Options[k] != v {
				return fmt.Errorf("volume %s mount options do not match", name)
			}
		}
		return nil
	}
	args := []string{"volume", "create", "--driver", "local"}
	keys := []string{}
	for k := range labels {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		args = append(args, "--label", k+"="+labels[k])
	}
	keys = nil
	for k := range options {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		args = append(args, "--opt", k+"="+options[k])
	}
	args = append(args, name)
	_, err = d.command(ctx, args...)
	return err
}
func (d *Docker) Create(ctx context.Context, w agent.Workload) error {
	return d.CreateWithRegistration(ctx, w, agent.Registration{})
}
func (d *Docker) CreateWithRegistration(ctx context.Context, w agent.Workload, registration agent.Registration) error {
	if w.ImageID == "" {
		return fmt.Errorf("runtime image has not been resolved")
	}
	gamepadArgs, err := d.gamepad()
	if err != nil {
		return err
	}
	if d.Config.GamepadEnabled() {
		label, err := d.command(ctx, "image", "inspect", "--format", `{{index .Config.Labels "io.kumori.virtual-gamepad"}}`, w.ImageID)
		if err != nil {
			return fmt.Errorf("inspect virtual gamepad image support: %w", err)
		}
		if strings.TrimSpace(string(label)) != "1" {
			return fmt.Errorf("image lacks virtual gamepad runtime support; rebuild it or set virtual_gamepad to false")
		}
	}

	s := w.Entry.Storage
	software := d.softwareVolume(w)
	player := d.playerVolume(w)
	labels := map[string]string{labelPrefix + "node": d.Config.NodeID, labelPrefix + "purpose": "software"}
	options := map[string]string{"type": "nfs", "o": fmt.Sprintf("addr=%s,port=%s,nfsvers=4.2,ro,hard", s.Server, s.Port), "device": ":" + s.Export}
	if err := d.ensureVolume(ctx, software, labels, options); err != nil {
		return err
	}
	if err := d.ensureVolume(ctx, player, map[string]string{labelPrefix + "node": d.Config.NodeID, labelPrefix + "purpose": "player", labelPrefix + "user": w.UserID, labelPrefix + "software": w.Entry.Definition.ID}, nil); err != nil {
		return err
	}
	// A labeled helper makes an interrupted mount/ownership probe recoverable by Remove.
	helper := d.name(w) + "-prepare"
	args := []string{"container", "create", "--name", helper, "--pull", "never", "--network", "none", "--user", "0", "--entrypoint", "sh"}
	args = append(args, d.labels(w)...)
	args = append(args, "--label", labelPrefix+"helper=true")
	args = append(args, "--mount", "type=volume,src="+software+",dst=/software,readonly,volume-nocopy", "--mount", "type=volume,src="+player+",dst=/player,volume-nocopy", w.ImageID, "-ec", "test -r /software; test -n \"$(ls -A /software)\"; chown 1000:1000 /player; chmod 0700 /player")
	// Cold disk-backed overlay2 layer creation after a large pull can exceed the 15s default command limit.
	if _, err := d.run(ctx, containerCreateTimeout, args...); err != nil {
		return err
	}
	if _, err := d.run(ctx, 30*time.Second, "start", "--attach", helper); err != nil {
		return err
	}
	out, err := d.command(ctx, "inspect", "--format", "{{.State.ExitCode}}", helper)
	if err != nil {
		return err
	}
	if strings.TrimSpace(string(out)) != "0" {
		return fmt.Errorf("software mount or player storage initialization failed")
	}
	if _, err := d.command(ctx, "rm", helper); err != nil {
		return err
	}
	// Check both mounts as the runtime player before starting any game process.
	probe := []string{"run", "--name", helper, "--pull", "never", "--network", "none", "--user", "1000:1000", "--entrypoint", "sh"}
	probe = append(probe, d.labels(w)...)
	probe = append(probe, "--label", labelPrefix+"helper=true")
	probe = append(probe, "--mount", "type=volume,src="+software+",dst=/software,readonly,volume-nocopy", "--mount", "type=volume,src="+player+",dst=/player,volume-nocopy", w.ImageID, "-ec", "test -r /software; test -x /software; test -w /player; probe=$(mktemp /player/.kumori-probe.XXXXXX); rm -- \"$probe\"")
	if _, err := d.run(ctx, containerCreateTimeout, probe...); err != nil {
		return err
	}
	if _, err := d.command(ctx, "rm", helper); err != nil {
		return err
	}
	gpuArgs, _, err := d.gpu(ctx)
	if err != nil {
		return err
	}
	args = []string{"container", "create", "--name", d.name(w), "--pull", "never", "--stop-timeout", strconv.Itoa(d.Config.StopSeconds), "--shm-size", "1g", "--ulimit", "core=0"}
	if w.LobbyID != "" {
		network, err := d.createLobbyArgs(ctx, registration)
		if err != nil {
			return err
		}
		args = append(args, network...)
	} else {
		args = append(args, "--network", "bridge")
	}
	args = append(args, d.labels(w)...)
	args = append(args, gpuArgs...)
	args = append(args, gamepadArgs...)
	for _, mount := range w.Entry.Definition.Mounts {
		args = append(args, "--label", labelPrefix+mount.Purpose+"-mount="+mount.ContainerPath)
	}
	for _, mount := range w.Entry.Definition.Mounts {
		name := player
		mode := ""
		if mount.Purpose == "software" {
			name = software
			mode = ",readonly"
		}
		args = append(args, "--mount", "type=volume,src="+name+",dst="+mount.ContainerPath+mode+",volume-nocopy")
	}
	if registration.Token != "" && d.Config.Upstream != nil && d.Config.Upstream.CABundleFile != "" {
		caBundle := d.Config.Upstream.CABundleFile
		info, err := os.Stat(caBundle)
		if err != nil || info.IsDir() {
			return fmt.Errorf("upstream ca_bundle_file must be an existing file")
		}
		args = append(args, "--mount", "type=bind,src="+caBundle+",dst=/run/kumori/ca-bundle.crt,readonly")
	}
	profile := w.Entry.Definition.Launch
	display := w.EffectiveDisplay()
	environment := map[string]string{"CONTAINERZ_AGENT_PORT": "8080", "CONTAINERZ_AGENT_BIND_ADDRESS": "0.0.0.0", "DISPLAY_WIDTH": strconv.Itoa(display.Width), "DISPLAY_HEIGHT": strconv.Itoa(display.Height), "DISPLAY_FPS": strconv.Itoa(display.FPS), "ENABLE_SSH": "0"}
	if registration.Token != "" {
		// Registered workloads signal outbound; keep direct HTTP private to this container.
		environment["CONTAINERZ_AGENT_BIND_ADDRESS"] = "127.0.0.1"
	} else {
		args = append(args, "--publish", "127.0.0.1::8080/tcp")
	}
	for key, value := range profile.Environment {
		if key == "GAME_STREAM_AGENT_URL" || key == "GAME_STREAM_LAUNCH_TOKEN" || key == "KUMORI_VIRTUAL_GAMEPAD" || key == "KUMORI_GAMEPAD_PORT" || key == "SSL_CERT_FILE" || strings.HasPrefix(key, "VIRTUAL_GAMEPAD_") {
			continue
		}
		environment[key] = value
	}
	if registration.Token != "" && d.Config.Upstream != nil && d.Config.Upstream.CABundleFile != "" {
		environment["SSL_CERT_FILE"] = "/run/kumori/ca-bundle.crt"
	}
	if w.LobbyID != "" {
		environment["ENABLE_SSH"] = "0"
		environment["CONTAINERZ_AGENT_BIND_ADDRESS"] = "127.0.0.1"
	}
	environment["KUMORI_VIRTUAL_GAMEPAD"] = "0"
	if d.Config.GamepadEnabled() {
		environment["KUMORI_VIRTUAL_GAMEPAD"] = "1"
		environment["KUMORI_GAMEPAD_PORT"] = "8081"
		environment["VIRTUAL_GAMEPAD_PORT"] = "8081"
		environment["VIRTUAL_GAMEPAD_PROFILE"] = "xbox360"
	}
	keys := []string{}
	for k := range environment {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, key := range keys {
		args = append(args, "--env", key+"="+environment[key])
	}
	if registration.Token != "" {
		file, err := os.CreateTemp(d.Config.StateDir, "kumori-streamer-*.env")
		if err != nil {
			return fmt.Errorf("create private streamer environment")
		}
		defer os.Remove(file.Name())
		_, writeErr := fmt.Fprintf(file, "GAME_STREAM_AGENT_URL=%s\nGAME_STREAM_LAUNCH_TOKEN=%s\n", registration.URL, registration.Token)
		closeErr := file.Close()
		if writeErr != nil || closeErr != nil {
			return fmt.Errorf("write private streamer environment")
		}
		args = append(args, "--env-file", file.Name())
	}
	if w.LobbyID != "" {
		launch, err := d.gatedLobbyLaunch(ctx, w)
		if err != nil {
			return err
		}
		args = append(args, launch...)
	} else {
		args = append(args, w.ImageID)
		if len(profile.Arguments) > 0 {
			out, err := d.command(ctx, "image", "inspect", "--format", "{{json .Config.Cmd}}", w.ImageID)
			if err != nil {
				return err
			}
			var command []string
			if err := json.Unmarshal(out, &command); err != nil || len(command) == 0 {
				return fmt.Errorf("runtime image needs a default command for launch arguments")
			}
			args = append(args, command...)
			args = append(args, profile.Arguments...)
		}
	}
	_, err = d.run(ctx, containerCreateTimeout, args...)
	if err != nil && registration.Token != "" {
		return fmt.Errorf("container creation failed with private streamer environment")
	}
	return err
}
func (d *Docker) Start(ctx context.Context, w agent.Workload) error {
	_, err := d.run(ctx, 30*time.Second, "start", d.name(w))
	if err != nil || w.LobbyID == "" {
		return err
	}
	return d.finishLobbyStart(ctx, w)
}
func (d *Docker) Ready(ctx context.Context, w agent.Workload) (bool, error) {
	out, err := d.run(ctx, 4*time.Second, "exec", d.name(w), "curl", "--silent", "--noproxy", "*", "--max-time", "1", "--output", "/dev/null", "--write-out", "%{http_code}", "http://127.0.0.1:8080/offer")
	if err != nil {
		return false, nil
	}
	return string(out) == "405", nil
}
func (d *Docker) Remove(ctx context.Context, w agent.Workload) (bool, error) {
	forced := false
	for _, name := range []string{d.name(w), d.name(w) + "-prepare"} {
		out, err := d.command(ctx, "ps", "-aq", "--filter", "name=^/"+name+"$")
		if err != nil {
			return forced, err
		}
		if strings.TrimSpace(string(out)) == "" {
			continue
		}
		out, err = d.command(ctx, "inspect", name)
		if err != nil {
			return forced, err
		}
		var items []inspection
		if err := json.Unmarshal(out, &items); err != nil {
			return forced, err
		}
		if len(items) != 1 || items[0].Config.Labels[labelPrefix+"node"] != d.Config.NodeID || items[0].Config.Labels[labelPrefix+"workload"] != w.ID {
			return forced, fmt.Errorf("refusing to remove a container with mismatched ownership")
		}
		// A previous removal attempt may already have stopped this container.
		if items[0].State.ExitCode == 137 {
			forced = true
		}
		if items[0].State.Running {
			out, err = d.run(ctx, time.Duration(d.Config.StopSeconds+15)*time.Second, "stop", "--time", strconv.Itoa(d.Config.StopSeconds), name)
			if err != nil {
				return forced, err
			}
			_ = out
			out, err = d.command(ctx, "inspect", "--format", "{{.State.ExitCode}}", name)
			if err != nil {
				return forced, err
			}
			if strings.TrimSpace(string(out)) == "137" {
				forced = true
			}
		}
		if _, err := d.command(ctx, "rm", name); err != nil {
			return forced, err
		}
		remaining, err := d.command(ctx, "ps", "-aq", "--filter", "name=^/"+name+"$")
		if err != nil {
			return forced, err
		}
		if strings.TrimSpace(string(remaining)) != "" {
			return forced, errors.New("container removal is not confirmed")
		}
	}
	return forced, nil
}

// Mount probes run only for live game containers and never write to shared software.
func (d *Docker) StorageChecks(ctx context.Context) map[string]agent.Check {
	checks := map[string]agent.Check{}
	out, err := d.command(ctx, "ps", "-q", "--filter", "label="+labelPrefix+"node="+d.Config.NodeID)
	if err != nil {
		checks["softwareStorage"] = agent.Check{Reason: err.Error()}
		return checks
	}
	ids := strings.Fields(string(out))
	if len(ids) == 0 {
		return checks
	}
	out, err = d.command(ctx, append([]string{"inspect"}, ids...)...)
	if err != nil {
		checks["softwareStorage"] = agent.Check{Reason: err.Error()}
		return checks
	}
	var items []inspection
	if err := json.Unmarshal(out, &items); err != nil {
		checks["softwareStorage"] = agent.Check{Reason: err.Error()}
		return checks
	}
	for _, item := range items {
		if item.Config.Labels[labelPrefix+"helper"] == "true" {
			continue
		}
		labels := item.Config.Labels
		id := labels[labelPrefix+"workload"]
		software, player := labels[labelPrefix+"software-mount"], labels[labelPrefix+"player-mount"]
		softwareRO, playerRW := false, false
		for _, mount := range item.Mounts {
			if mount.Destination == software && !mount.RW {
				softwareRO = true
			}
			if mount.Destination == player && mount.RW {
				playerRW = true
			}
		}
		if !softwareRO || !playerRW {
			checks["mounts:"+id] = agent.Check{Reason: "expected read-only software and writable player mounts are missing"}
			continue
		}
		_, err := d.run(ctx, 3*time.Second, "exec", "--user", "1000:1000", item.ID, "sh", "-ec", `test -r "$1" && test -x "$1" && test -w "$2"`, "mount-check", software, player)
		check := agent.Check{Ready: err == nil}
		if err != nil {
			check.Reason = "software/player mount access failed: " + err.Error()
		}
		checks["mounts:"+id] = check
	}
	return checks
}
