package upstream

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/cookiejar"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
	"github.com/kkps-d/kumori-remote/node-agent/internal/linuxhost"
)

const integrationPassword = "integration-password-1234"

type apiBrowser struct {
	url    string
	client *http.Client
	csrf   string
}

func (b *apiBrowser) call(t *testing.T, method, path, key string, body any, want int) []byte {
	t.Helper()
	var reader io.Reader
	if body != nil {
		data, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		reader = bytes.NewReader(data)
	}
	request, err := http.NewRequest(method, b.url+path, reader)
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("X-CSRF-Token", b.csrf)
	if key != "" {
		request.Header.Set("Idempotency-Key", key)
	}
	response, err := b.client.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	data, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatal(err)
	}
	if response.StatusCode != want {
		t.Fatalf("%s %s: got %d want %d: %s", method, path, response.StatusCode, want, data)
	}
	return data
}
func login(t *testing.T, url, name string) *apiBrowser {
	t.Helper()
	jar, _ := cookiejar.New(nil)
	b := &apiBrowser{url: url, client: &http.Client{Jar: jar, Timeout: 5 * time.Second}}
	data := b.call(t, "POST", "/api/v1/auth/login", "", map[string]string{"username": name, "password": integrationPassword}, 200)
	var reply struct {
		CSRF string `json:"csrfToken"`
	}
	if err := json.Unmarshal(data, &reply); err != nil {
		t.Fatal(err)
	}
	b.csrf = reply.CSRF
	return b
}

type serviceProcess struct {
	cmd  *exec.Cmd
	log  *os.File
	done chan error
}

func startFrontDesk(t *testing.T, binary, config, url string) *serviceProcess {
	t.Helper()
	log, err := os.CreateTemp(t.TempDir(), "front-desk-*.log")
	if err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command(binary, "serve", "--config", config)
	cmd.Stdout = log
	cmd.Stderr = log
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	p := &serviceProcess{cmd: cmd, log: log, done: make(chan error, 1)}
	go func() { p.done <- cmd.Wait() }()
	t.Cleanup(func() { p.stop(t) })
	eventually(t, func() bool {
		response, err := http.Get(url + "/api/v1/auth/session")
		if err != nil {
			return false
		}
		response.Body.Close()
		return true
	})
	return p
}
func (p *serviceProcess) stop(t *testing.T) {
	t.Helper()
	if p.cmd == nil {
		return
	}
	_ = p.cmd.Process.Signal(syscall.SIGTERM)
	select {
	case err := <-p.done:
		if err != nil {
			data, _ := os.ReadFile(p.log.Name())
			t.Errorf("front-desk exit: %v: %s", err, data)
		}
	case <-time.After(8 * time.Second):
		_ = p.cmd.Process.Kill()
		<-p.done
		t.Error("front-desk did not stop")
	}
	p.cmd = nil
	_ = p.log.Close()
}

// The service is a subprocess so this test exercises its public HTTP/WSS API
// without importing another module's internal storage or server packages.
func TestFrontDeskDurableRecovery(t *testing.T) {
	binary := filepath.Join(t.TempDir(), "front-desk")
	build := exec.Command("go", "build", "-race", "-o", binary, "./cmd/front-desk")
	build.Dir = "../../../front-desk"
	if output, err := build.CombinedOutput(); err != nil {
		t.Fatalf("build front-desk: %v: %s", err, output)
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	address := listener.Addr().String()
	listener.Close()
	url := "http://" + address
	dir := t.TempDir()
	configFile := filepath.Join(dir, "front-desk.json")
	data, _ := json.Marshal(map[string]any{"listen": address, "public_origin": url, "state_directory": filepath.Join(dir, "state"), "development": true})
	if err := os.WriteFile(configFile, data, 0600); err != nil {
		t.Fatal(err)
	}
	passwordFile := filepath.Join(dir, "password")
	if err := os.WriteFile(passwordFile, []byte(integrationPassword), 0600); err != nil {
		t.Fatal(err)
	}
	bootstrap := exec.Command(binary, "bootstrap-admin", "--config", configFile, "--username", "operator", "--password-file", passwordFile)
	if output, err := bootstrap.CombinedOutput(); err != nil {
		t.Fatalf("bootstrap: %v: %s", err, output)
	}
	service := startFrontDesk(t, binary, configFile, url)
	admin := login(t, url, "operator")
	r := &runtimeStub{containers: map[string]agent.Container{}}
	cat := &catalogStub{entry: entry()}
	nodeDir := filepath.Join(t.TempDir(), "node")
	config := agent.Config{NodeID: "test-node", StateDir: nodeDir, ReconcileSeconds: 1, MonitorSeconds: 5, StartupSeconds: 180, StopSeconds: 15}
	var manager *agent.Manager
	var stopNode func()
	startNode := func() {
		store, err := linuxhost.OpenStore(nodeDir)
		if err != nil {
			t.Fatal(err)
		}
		manager, err = agent.NewManager(config, r, cat, nil, store)
		if err != nil {
			t.Fatal(err)
		}
		ctx, cancel := context.WithCancel(context.Background())
		done := make(chan struct{})
		go func() {
			defer close(done)
			tick := time.NewTicker(10 * time.Millisecond)
			defer tick.Stop()
			for {
				manager.Reconcile(ctx)
				select {
				case <-ctx.Done():
					return
				case <-tick.C:
				}
			}
		}()
		clientDone := make(chan struct{})
		if config.Upstream != nil {
			client, err := New(config, manager)
			if err != nil {
				t.Fatal(err)
			}
			client.retryUnit = 10 * time.Millisecond
			go func() { defer close(clientDone); client.Run(ctx) }()
		} else {
			close(clientDone)
		}
		stopNode = func() { cancel(); <-clientDone; <-done; _ = store.Close() }
	}
	startNode()
	stateID := manager.StateID()
	stopNode()
	enrollment := admin.call(t, "POST", "/api/v1/admin/authority", "", map[string]string{"authorityId": config.NodeID, "kind": "standalone", "stateId": stateID}, 201)
	var enrolled struct {
		Token       string `json:"token"`
		FrontDeskID string `json:"frontDeskId"`
	}
	if err := json.Unmarshal(enrollment, &enrolled); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"alice", "bobby"} {
		admin.call(t, "POST", "/api/v1/admin/accounts", "", map[string]string{"username": name, "password": integrationPassword, "role": "user"}, 201)
	}
	alice := login(t, url, "alice")
	bob := login(t, url, "bobby")
	tokenPath := filepath.Join(dir, "token")
	if err := os.WriteFile(tokenPath, []byte(enrolled.Token), 0600); err != nil {
		t.Fatal(err)
	}
	config.Upstream = &agent.UpstreamConfig{URL: "ws" + strings.TrimPrefix(url, "http") + protocol.Endpoint, FrontDeskID: enrolled.FrontDeskID, CredentialFile: tokenPath}
	startNode()
	defer func() { stopNode() }()
	var revision string
	eventually(t, func() bool {
		data := alice.call(t, "GET", "/api/v1/catalog", "", nil, 200)
		var library struct {
			Games []struct {
				Revision  string `json:"catalogRevision"`
				Available bool   `json:"available"`
			}
		}
		_ = json.Unmarshal(data, &library)
		if len(library.Games) == 1 && library.Games[0].Available {
			revision = library.Games[0].Revision
			return true
		}
		return false
	})
	body := map[string]any{"softwareId": "openarena", "softwareVersion": "0.8.8", "catalogRevision": revision, "display": map[string]int{"fps": 45}}
	response := alice.call(t, "POST", "/api/v1/play", "launch-key", body, 202)
	var workload struct {
		ID string `json:"workloadId"`
	}
	_ = json.Unmarshal(response, &workload)
	if workload.ID == "" {
		t.Fatal(string(response))
	}
	waitState := func(state string) {
		t.Helper()
		eventually(t, func() bool {
			data := alice.call(t, "GET", "/api/v1/workloads", "", nil, 200)
			var list struct {
				Workloads []struct {
					ID      string            `json:"workloadId"`
					State   string            `json:"state"`
					Display *protocol.Display `json:"display"`
					Stale   bool              `json:"stale"`
				}
			}
			_ = json.Unmarshal(data, &list)
			for _, w := range list.Workloads {
				if w.ID == workload.ID && w.State == state && !w.Stale {
					if w.Display == nil || w.Display.FPS != 45 || w.Display.Width != 1280 {
						t.Fatal("resolved display changed", w)
					}
					return true
				}
			}
			return false
		})
	}
	waitState("running")
	if r.count() != 1 {
		t.Fatal("unexpected container count", r.count())
	}
	if data := bob.call(t, "GET", "/api/v1/workloads", "", nil, 200); strings.Contains(string(data), workload.ID) {
		t.Fatal("another player saw workload")
	}
	bob.call(t, "POST", "/api/v1/workloads/"+workload.ID+"/stop", "foreign-stop", map[string]any{}, 404)
	alice.call(t, "POST", "/api/v1/play", "launch-key", body, 202)
	conflict := map[string]any{"softwareId": "openarena", "softwareVersion": "0.8.8", "catalogRevision": revision}
	alice.call(t, "POST", "/api/v1/play", "launch-key", conflict, 409)
	service.stop(t)
	eventually(t, func() bool { return manager.Snapshot().Upstream.State == "retrying" })
	if s := manager.Snapshot(); s.Workloads[0].State != "running" {
		t.Fatal("disconnect stopped game")
	}
	service = startFrontDesk(t, binary, configFile, url)
	waitState("running")
	stopNode()
	startNode()
	if manager.StateID() != stateID {
		t.Fatal("state identity changed")
	}
	waitState("running")
	if r.count() != 1 {
		t.Fatal("restart relaunched accepted game", r.count())
	}
	stopNode()
	eventually(t, func() bool {
		data := alice.call(t, "GET", "/api/v1/catalog", "", nil, 200)
		return strings.Contains(string(data), `"available":false`)
	})
	alice.call(t, "POST", "/api/v1/workloads/"+workload.ID+"/stop", "offline-stop", map[string]any{}, 202)
	startNode()
	waitState("stopped")
	alice.call(t, "POST", "/api/v1/workloads/"+workload.ID+"/stop", "offline-stop", map[string]any{}, 202)
	if r.count() != 1 {
		t.Fatal("offline Stop created a replacement game")
	}
	// An unknown owned container must retain its fail-closed reason over real WSS.
	r.mu.Lock()
	r.containers["orphan"] = agent.Container{WorkloadID: "orphan", UserID: "other", SoftwareID: "openarena", Version: "0.8.8"}
	r.mu.Unlock()
	eventually(t, func() bool {
		data := admin.call(t, "GET", "/api/v1/admin/authority", "", nil, 200)
		var authority struct {
			Observation struct {
				Inventory protocol.Check `json:"inventory"`
			} `json:"observation"`
		}
		if err := json.Unmarshal(data, &authority); err != nil {
			t.Fatal(err)
		}
		return !authority.Observation.Inventory.Ready && authority.Observation.Inventory.Reason == protocol.InventoryOwnershipConflictReason
	})
	// Tokens and authority/player identities stay out of player projections.
	for _, path := range []string{"/api/v1/catalog", "/api/v1/workloads"} {
		data := alice.call(t, "GET", path, "", nil, 200)
		for _, secret := range []string{enrolled.Token, `"playerId"`, `"userId"`, `"authorityId"`, `"stateId"`} {
			if strings.Contains(string(data), secret) {
				t.Fatalf("%s exposed %s", path, secret)
			}
		}
	}
}
