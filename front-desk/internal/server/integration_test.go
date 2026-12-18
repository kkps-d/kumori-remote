package server

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
	"github.com/kkps-d/kumori-remote/front-desk/internal/sqlstore"
)

const testPassword = "test-password-long-enough"

type browser struct {
	client *http.Client
	csrf   string
	url    string
}

func (b *browser) request(t *testing.T, method, path, key string, body any) (int, []byte) {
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
	return response.StatusCode, data
}
func (b *browser) expect(t *testing.T, method, path, key string, body any, status int) []byte {
	t.Helper()
	code, data := b.request(t, method, path, key, body)
	if code != status {
		t.Fatalf("%s %s: got %d want %d: %s", method, path, code, status, data)
	}
	return data
}
func newBrowser(t *testing.T, url, username string) *browser {
	t.Helper()
	jar, _ := cookiejar.New(nil)
	b := &browser{client: &http.Client{Jar: jar, Timeout: 5 * time.Second}, url: url}
	data := b.expect(t, "POST", "/api/v1/auth/login", "", map[string]string{"username": username, "password": testPassword}, 200)
	var login struct {
		CSRF string `json:"csrfToken"`
	}
	if err := json.Unmarshal(data, &login); err != nil {
		t.Fatal(err)
	}
	b.csrf = login.CSRF
	return b
}

type fixtureServer struct {
	store     *sqlstore.Store
	app       *App
	http      *httptest.Server
	admin     *browser
	directory string
	failure   *failingRepository
}

func setup(t *testing.T, configure ...func(*Config)) *fixtureServer {
	t.Helper()
	directory := t.TempDir()
	store, err := sqlstore.Open(directory)
	if err != nil {
		t.Fatal(err)
	}
	if err := Bootstrap(context.Background(), store, "operator", testPassword); err != nil {
		t.Fatal(err)
	}
	wrapper := &failingRepository{Repository: store}
	config := Config{Origin: "http://127.0.0.1:8080", StateDirectory: directory, Development: true}
	for _, apply := range configure {
		apply(&config)
	}
	app, err := New(wrapper, config)
	if err != nil {
		t.Fatal(err)
	}
	httpServer := httptest.NewUnstartedServer(app.Handler())
	if config.UIDirectory != "" {
		app.config.Origin = "http://" + httpServer.Listener.Addr().String()
	}
	httpServer.Start()
	f := &fixtureServer{store: store, app: app, http: httpServer, directory: directory, failure: wrapper}
	f.admin = newBrowser(t, httpServer.URL, "operator")
	t.Cleanup(func() { f.app.Close(); f.http.Close(); _ = f.store.Close() })
	return f
}
func (f *fixtureServer) account(t *testing.T, name string, playerIDs ...string) domain.Account {
	t.Helper()
	body := map[string]string{"username": name, "password": testPassword, "role": "user"}
	if len(playerIDs) > 0 {
		body["playerId"] = playerIDs[0]
	}
	data := f.admin.expect(t, "POST", "/api/v1/admin/accounts", "", body, 201)
	var account domain.Account
	if err := json.Unmarshal(data, &account); err != nil {
		t.Fatal(err)
	}
	return account
}
func (f *fixtureServer) enroll(t *testing.T, kinds ...string) string {
	t.Helper()
	kind := "standalone"
	if len(kinds) > 0 {
		kind = kinds[0]
	}
	data := f.admin.expect(t, "POST", "/api/v1/admin/authority", "", map[string]string{"authorityId": "node", "stateId": "state", "kind": kind}, 201)
	var result struct {
		Token string `json:"token"`
	}
	if err := json.Unmarshal(data, &result); err != nil {
		t.Fatal(err)
	}
	return result.Token
}
func eventually(t *testing.T, condition func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if condition() {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("condition did not become true")
}
func (f *fixtureServer) ready() bool {
	state, err := f.store.Read(context.Background())
	if err != nil {
		return false
	}
	f.app.mu.Lock()
	defer f.app.mu.Unlock()
	return f.app.ready(state.Observation)
}

type simState struct {
	Results   map[string]protocol.Result   `json:"results"`
	Workloads map[string]protocol.Workload `json:"workloads"`
	Users     map[string]protocol.User     `json:"users"`
}
type simAuthority struct {
	mu           sync.Mutex
	state        simState
	path         string
	conn         *websocket.Conn
	id           string
	sequence     uint64
	received     chan protocol.CommandMessage
	dropResults  bool
	holdCommands bool
	done         chan struct{}
}

func startAuthority(t *testing.T, f *fixtureServer, token, path string, kinds ...string) *simAuthority {
	t.Helper()
	sim := &simAuthority{path: path, received: make(chan protocol.CommandMessage, 64), done: make(chan struct{}), state: simState{Results: map[string]protocol.Result{}, Workloads: map[string]protocol.Workload{}, Users: map[string]protocol.User{}}}
	if data, err := os.ReadFile(path); err == nil {
		if err := json.Unmarshal(data, &sim.state); err != nil {
			t.Fatal(err)
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(f.http.URL, "http")+protocol.Endpoint, &websocket.DialOptions{Subprotocols: []string{protocol.Subprotocol}, HTTPHeader: http.Header{"Authorization": []string{"Bearer " + token}}})
	if err != nil {
		t.Fatal(err)
	}
	sim.conn = conn
	kind := "standalone"
	if len(kinds) > 0 {
		kind = kinds[0]
	}
	sim.send(t, &protocol.Hello{Type: "hello", AuthorityID: "node", StateID: "state", BootID: "boot", AgentVersion: "test", Kind: kind})
	_, data, err := conn.Read(ctx)
	if err != nil {
		t.Fatal(err)
	}
	decoded, err := protocol.Decode(data)
	if err != nil {
		t.Fatal(err)
	}
	sim.id = decoded.(*protocol.Welcome).ConnectionID
	sim.snapshot(t)
	_, data, err = conn.Read(ctx)
	if err != nil {
		t.Fatal(err)
	}
	decoded, err = protocol.Decode(data)
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := decoded.(*protocol.SnapshotAck); !ok {
		t.Fatalf("expected snapshot ack: %s", data)
	}
	sim.sequence++
	check := protocol.Check{Ready: true}
	sim.send(t, &protocol.Update{Header: sim.header("update"), Sequence: sim.sequence, ObservedAt: time.Now().UTC(), Inventory: &check})
	go sim.run()
	t.Cleanup(func() { sim.conn.CloseNow(); <-sim.done })
	return sim
}
func (s *simAuthority) header(kind string) protocol.Header {
	return protocol.Header{Type: kind, ConnectionID: s.id}
}
func (s *simAuthority) send(t *testing.T, message any) {
	t.Helper()
	if err := s.write(message); err != nil {
		t.Fatal(err)
	}
}
func (s *simAuthority) write(message any) error {
	data, err := protocol.Encode(message)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	return s.conn.Write(ctx, websocket.MessageText, data)
}
func (s *simAuthority) snapshot(t *testing.T) {
	t.Helper()
	s.mu.Lock()
	defer s.mu.Unlock()
	s.sequence++
	identity := protocol.SnapshotIdentity{Header: s.header("snapshot.begin"), SnapshotID: "snapshot", Sequence: s.sequence}
	now := time.Now().UTC()
	s.send(t, &protocol.SnapshotBegin{SnapshotIdentity: identity, ObservedAt: now, Inventory: protocol.Check{Ready: true}, CatalogStatus: protocol.CatalogStatus{Available: true, Revision: "catalog", ObservedAt: &now}, Counts: protocol.Counts{Users: len(s.state.Users), Workloads: len(s.state.Workloads), Catalog: 1}})
	users := []json.RawMessage{}
	for _, value := range s.state.Users {
		data, _ := json.Marshal(value)
		users = append(users, data)
	}
	works := []json.RawMessage{}
	for _, value := range s.state.Workloads {
		data, _ := json.Marshal(value)
		works = append(works, data)
	}
	entry := protocol.CatalogEntry{SoftwareID: "openarena", SoftwareVersion: "0.8.8", SoftwareName: "OpenArena", SoftwarePlatform: "Linux", ExecutionEnvironment: "container", LaunchDefaults: protocol.Display{Width: 1280, Height: 720, FPS: 60}}
	data, _ := json.Marshal(entry)
	for _, page := range []struct {
		name  string
		items []json.RawMessage
	}{{"users", users}, {"workloads", works}, {"catalog", []json.RawMessage{data}}} {
		if len(page.items) == 0 {
			continue
		}
		identity.Type = "snapshot.page"
		s.send(t, &protocol.SnapshotPage{SnapshotIdentity: identity, Collection: page.name, Items: page.items})
	}
	identity.Type = "snapshot.end"
	s.send(t, &protocol.SnapshotEnd{SnapshotIdentity: identity})
}
func (s *simAuthority) save() error {
	data, err := json.Marshal(s.state)
	if err != nil {
		return err
	}
	file, err := os.CreateTemp(filepath.Dir(s.path), "ledger-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	if _, err := file.Write(data); err != nil {
		file.Close()
		return err
	}
	if err := file.Sync(); err != nil {
		file.Close()
		return err
	}
	if err := file.Close(); err != nil {
		return err
	}
	return os.Rename(file.Name(), s.path)
}
func (s *simAuthority) run() {
	defer close(s.done)
	for {
		_, data, err := s.conn.Read(context.Background())
		if err != nil {
			return
		}
		message, err := protocol.Decode(data)
		if err != nil {
			return
		}
		s.mu.Lock()
		err = s.handle(message)
		s.mu.Unlock()
		if err != nil {
			return
		}
	}
}
func (s *simAuthority) handle(message any) error {
	switch message := message.(type) {
	case *protocol.Lookup:
		result := protocol.LookupResult{Header: s.header("lookup.result"), RequestID: message.RequestID, Results: []protocol.LookupEntry{}}
		for _, id := range message.CommandIDs {
			entry := protocol.LookupEntry{CommandID: id, Status: "unknown"}
			if old, ok := s.state.Results[id]; ok {
				old.Header = s.header("result")
				entry.Status = string(old.Outcome)
				entry.Result = &old
			}
			result.Results = append(result.Results, entry)
		}
		return s.write(&result)
	case *protocol.CommandMessage:
		s.received <- *message
		if s.holdCommands {
			return nil
		}
		command := message.Command
		result, exists := s.state.Results[command.CommandID]
		if !exists {
			result = protocol.Result{Header: s.header("result"), CommandID: command.CommandID, Operation: message.Operation, Outcome: protocol.Accepted, WorkloadID: command.WorkloadID}
			now := time.Now().UTC()
			if message.Operation == protocol.Play {
				display := protocol.Display{Width: 1280, Height: 720, FPS: 60}
				if command.Display != nil {
					if command.Display.Width != nil {
						display.Width = *command.Display.Width
					}
					if command.Display.Height != nil {
						display.Height = *command.Display.Height
					}
					if command.Display.FPS != nil {
						display.FPS = *command.Display.FPS
					}
				}
				reused := false
				result.Reused = &reused
				result.Display = &display
				if _, exists := s.state.Users[command.UserID]; !exists {
					s.state.Users[command.UserID] = protocol.User{UserID: command.UserID, DisplayName: command.UserID, CreatedAt: now, UpdatedAt: now}
				}
				s.state.Workloads[command.WorkloadID] = protocol.Workload{LocalAgentURL: "http://127.0.0.1:45678", WorkloadID: command.WorkloadID, UserID: command.UserID, SoftwareID: command.SoftwareID, SoftwareVersion: command.SoftwareVersion, State: "running", Display: display, CreatedAt: now, UpdatedAt: now}
			} else {
				workload, ok := s.state.Workloads[command.WorkloadID]
				if !ok {
					result.Outcome = protocol.Rejected
					result.WorkloadID = ""
					result.Code = protocol.WorkloadNotFound
					result.Message = "unknown workload"
				} else {
					workload.State = "stopped"
					workload.UpdatedAt = now
					s.state.Workloads[workload.WorkloadID] = workload
				}
			}
			s.state.Results[command.CommandID] = result
			if err := s.save(); err != nil {
				return err
			}
		}
		result.Header = s.header("result")
		if !s.dropResults {
			if err := s.write(&result); err != nil {
				return err
			}
		}
		s.sequence++
		users := []protocol.User{}
		for _, user := range s.state.Users {
			users = append(users, user)
		}
		workloads := []protocol.Workload{}
		for _, workload := range s.state.Workloads {
			workloads = append(workloads, workload)
		}
		return s.write(&protocol.Update{Header: s.header("update"), Sequence: s.sequence, ObservedAt: time.Now().UTC(), Users: users, Workloads: workloads})
	default:
		return nil
	}
}
func launchBody(t *testing.T, player *browser) map[string]any {
	t.Helper()
	data := player.expect(t, "GET", "/api/v1/catalog", "", nil, 200)
	var catalog struct {
		Games []playerGame `json:"games"`
	}
	if err := json.Unmarshal(data, &catalog); err != nil {
		t.Fatal(err)
	}
	for _, game := range catalog.Games {
		if game.SoftwareID == "openarena" {
			return map[string]any{"softwareId": game.SoftwareID, "softwareVersion": game.SoftwareVersion, "catalogRevision": game.CatalogRevision, "display": map[string]int{"fps": 45}}
		}
	}
	t.Fatal("OpenArena missing from player catalog")
	return nil
}
func TestPlayerLaunchStopAndIdempotencyOverWSS(t *testing.T) {
	f := setup(t)
	f.account(t, "alice", "alice-save")
	f.account(t, "bob", "bob-save")
	token := f.enroll(t)
	node := startAuthority(t, f, token, filepath.Join(t.TempDir(), "ledger.json"))
	eventually(t, f.ready)
	player := newBrowser(t, f.http.URL, "alice")
	other := newBrowser(t, f.http.URL, "bob")
	data := player.expect(t, "POST", "/api/v1/play", "launch-one", launchBody(t, player), 202)
	var workload playerWorkload
	if err := json.Unmarshal(data, &workload); err != nil {
		t.Fatal(err)
	}
	intent := domain.Intent{ID: workload.ID, Status: workload.Status}
	again := player.expect(t, "POST", "/api/v1/play", "launch-one", launchBody(t, player), 202)
	var retry playerWorkload
	_ = json.Unmarshal(again, &retry)
	if retry.ID != intent.ID {
		t.Fatal("HTTP retry created another attempt")
	}
	changed := launchBody(t, player)
	changed["display"] = map[string]int{"fps": 60}
	player.expect(t, "POST", "/api/v1/play", "launch-one", changed, 409)
	eventually(t, func() bool {
		state, _ := f.store.Read(context.Background())
		return state.Intents[intent.ID].Status == "accepted"
	})
	node.mu.Lock()
	storedWorkload := node.state.Workloads[intent.ID]
	node.mu.Unlock()
	if storedWorkload.UserID != "alice-save" || storedWorkload.Display.FPS != 45 {
		t.Fatal("player identity or effective display lost")
	}
	other.expect(t, "POST", "/api/v1/workloads/"+intent.ID+"/stop", "forbidden", map[string]any{}, 404)
	private := other.expect(t, "GET", "/api/v1/workloads", "", nil, 200)
	if bytes.Contains(private, []byte(intent.ID)) {
		t.Fatal("another player saw private workload")
	}
	player.expect(t, "GET", "/api/v1/admin/authority", "", nil, 403)
	player.expect(t, "POST", "/api/v1/workloads/"+intent.ID+"/stop", "stop-one", map[string]any{}, 202)
	eventually(t, func() bool {
		state, _ := f.store.Read(context.Background())
		return state.Intents[intent.ID].Status == "stopped"
	})
	state, _ := f.store.Read(context.Background())
	if len(state.Commands) != 2 {
		t.Fatalf("expected one Play and one Stop: %+v", state.Commands)
	}
}
