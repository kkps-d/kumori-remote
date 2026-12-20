package server

import (
	"context"
	"encoding/json"
	"github.com/coder/websocket"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func dialAuthority(t *testing.T, f *fixtureServer, token string, subprotocol bool) (*websocket.Conn, *http.Response, error) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	options := &websocket.DialOptions{HTTPHeader: http.Header{"Authorization": []string{"Bearer " + token}}}
	if subprotocol {
		options.Subprotocols = []string{protocol.Subprotocol}
	}
	return websocket.Dial(ctx, "ws"+strings.TrimPrefix(f.http.URL, "http")+protocol.Endpoint, options)
}
func TestNodeAuthenticationStateMismatchReplacementAndRevocation(t *testing.T) {
	f := setup(t)
	token := f.enroll(t)
	for _, test := range []struct {
		token    string
		protocol bool
		status   int
	}{{"wrong", true, 401}, {token, false, 426}} {
		conn, response, err := dialAuthority(t, f, test.token, test.protocol)
		if conn != nil {
			conn.CloseNow()
		}
		if err == nil || response == nil || response.StatusCode != test.status {
			t.Fatalf("unexpected upgrade result: %+v %v", response, err)
		}
	}
	path := filepath.Join(t.TempDir(), "ledger.json")
	old := startAuthority(t, f, token, path)
	eventually(t, f.ready)
	invalid, _, err := dialAuthority(t, f, token, true)
	if err != nil {
		t.Fatal(err)
	}
	defer invalid.CloseNow()
	data, _ := protocol.Encode(&protocol.Hello{Type: "hello", AuthorityID: "node", StateID: "different-state", BootID: "boot", AgentVersion: "test", Kind: "standalone"})
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if err := invalid.Write(ctx, websocket.MessageText, data); err != nil {
		t.Fatal(err)
	}
	if _, _, err := invalid.Read(ctx); err == nil {
		t.Fatal("changed state identity accepted")
	}
	if !f.ready() {
		t.Fatal("invalid hello displaced valid connection")
	}
	replacement := startAuthority(t, f, token, path)
	eventually(t, f.ready)
	select {
	case <-old.done:
	case <-time.After(3 * time.Second):
		t.Fatal("old connection not fenced")
	}
	data = f.admin.expect(t, "POST", "/api/v1/admin/authority/token", "", map[string]any{}, 200)
	var rotated struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(data, &rotated)
	eventually(t, func() bool { return !f.ready() })
	select {
	case <-replacement.done:
	case <-time.After(3 * time.Second):
		t.Fatal("rotated credential left connection active")
	}
	if conn, response, err := dialAuthority(t, f, token, true); err == nil || response.StatusCode != 401 {
		if conn != nil {
			conn.CloseNow()
		}
		t.Fatal("old token accepted")
	}
	startAuthority(t, f, rotated.Token, path)
	eventually(t, f.ready)
	f.admin.expect(t, "PATCH", "/api/v1/admin/authority", "", map[string]bool{"enabled": false}, 200)
	if conn, response, err := dialAuthority(t, f, rotated.Token, true); err == nil || response.StatusCode != 403 {
		if conn != nil {
			conn.CloseNow()
		}
		t.Fatal("disabled node accepted")
	}
	detail := f.admin.expect(t, "GET", "/api/v1/admin/authority", "", nil, 200)
	if strings.Contains(string(detail), rotated.Token) || strings.Contains(string(detail), "tokenHash") {
		t.Fatal("node view leaked credential")
	}
}
func TestMalformedSnapshotRetainsPreviousObservation(t *testing.T) {
	f := setup(t)
	token := f.enroll(t)
	startAuthority(t, f, token, filepath.Join(t.TempDir(), "ledger.json"))
	eventually(t, f.ready)
	before, _ := f.store.Read(context.Background())
	conn, _, err := dialAuthority(t, f, token, true)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	hello, _ := protocol.Encode(&protocol.Hello{Type: "hello", AuthorityID: "node", StateID: "state", BootID: "boot", AgentVersion: "test", Kind: "standalone"})
	if err := conn.Write(ctx, websocket.MessageText, hello); err != nil {
		t.Fatal(err)
	}
	_, data, err := conn.Read(ctx)
	if err != nil {
		t.Fatal(err)
	}
	message, _ := protocol.Decode(data)
	welcome := message.(*protocol.Welcome)
	begin := snapshotBegin()
	begin.ConnectionID = welcome.ConnectionID
	encoded, _ := protocol.Encode(&begin)
	if err := conn.Write(ctx, websocket.MessageText, encoded); err != nil {
		t.Fatal(err)
	}
	identity := begin.SnapshotIdentity
	identity.Type = "snapshot.end"
	encoded, _ = protocol.Encode(&protocol.SnapshotEnd{SnapshotIdentity: identity})
	_ = conn.Write(ctx, websocket.MessageText, encoded)
	_, _, _ = conn.Read(ctx)
	after, _ := f.store.Read(context.Background())
	if after.Observation.ConnectionID != before.Observation.ConnectionID {
		t.Fatal("partial snapshot replaced prior observation")
	}
	if f.ready() {
		t.Fatal("incomplete snapshot left node ready")
	}
}
func TestStaleInventoryAndCatalogBlockLaunch(t *testing.T) {
	f := setup(t)
	f.account(t, "alice", "save")
	token := f.enroll(t)
	startAuthority(t, f, token, filepath.Join(t.TempDir(), "ledger.json"))
	eventually(t, f.ready)
	player := newBrowser(t, f.http.URL, "alice")
	for _, scenario := range []string{"inventory", "catalog"} {
		if err := f.store.Transact(context.Background(), func(s *domain.State) error {
			observation := s.Observation
			if scenario == "inventory" {
				observation.InventoryReceived = time.Now().Add(-time.Minute)
			} else {
				observation.InventoryReceived = time.Now()
				old := time.Now().Add(-time.Hour)
				observation.CatalogStatus.ObservedAt = &old
			}
			s.Observation = observation
			return nil
		}); err != nil {
			t.Fatal(err)
		}
		player.expect(t, "POST", "/api/v1/play", scenario, launchBody(t, player), 409)
	}
}

func TestOversizedFrameDisconnectsWithoutApplyingState(t *testing.T) {
	f := setup(t)
	token := f.enroll(t)
	conn, _, err := dialAuthority(t, f, token, true)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	data, _ := protocol.Encode(&protocol.Hello{Type: "hello", AuthorityID: "node", StateID: "state", BootID: "boot", AgentVersion: "test", Kind: "standalone"})
	if err := conn.Write(ctx, websocket.MessageText, data); err != nil {
		t.Fatal(err)
	}
	if _, _, err := conn.Read(ctx); err != nil {
		t.Fatal(err)
	}
	oversized := []byte(`{"type":"update","padding":"` + strings.Repeat("x", protocol.MaxMessageBytes) + `"}`)
	_ = conn.Write(ctx, websocket.MessageText, oversized)
	if _, _, err := conn.Read(ctx); err == nil {
		t.Fatal("oversized frame accepted")
	}
	state, _ := f.store.Read(context.Background())
	if state.Observation.ConnectionID != "" {
		t.Fatal("oversized frame changed observation")
	}
}
func TestSlowConsumerWriteIsBounded(t *testing.T) {
	accepted := make(chan *websocket.Conn, 1)
	host := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := websocket.Accept(w, r, nil)
		if err == nil {
			accepted <- conn
		}
	}))
	defer host.Close()
	client, _, err := websocket.Dial(context.Background(), "ws"+strings.TrimPrefix(host.URL, "http"), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer client.CloseNow()
	conn := <-accepted
	defer conn.CloseNow()
	link := &authorityLink{conn: conn}
	ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
	defer cancel()
	payload := &protocol.Error{Type: "error", Code: "test", Message: strings.Repeat("x", 512<<10)}
	failed := false
	for range 100 {
		if err := link.write(ctx, payload); err != nil {
			failed = true
			break
		}
	}
	if !failed {
		t.Fatal("unread peer did not bound writes")
	}
}

func TestSequenceGapResyncAcceptsNextSnapshotSequence(t *testing.T) {
	f := setup(t)
	token := f.enroll(t)
	conn, _, err := dialAuthority(t, f, token, true)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	node := &simAuthority{conn: conn, state: simState{Results: map[string]protocol.Result{}, Users: map[string]protocol.User{}, Workloads: map[string]protocol.Workload{}}}
	node.send(t, &protocol.Hello{Type: "hello", AuthorityID: "node", StateID: "state", BootID: "boot", AgentVersion: "test", Kind: "standalone"})
	_, data, err := conn.Read(ctx)
	if err != nil {
		t.Fatal(err)
	}
	message, err := protocol.Decode(data)
	if err != nil {
		t.Fatal(err)
	}
	node.id = message.(*protocol.Welcome).ConnectionID
	node.snapshot(t)
	if _, _, err := conn.Read(ctx); err != nil {
		t.Fatal(err)
	}
	node.sequence++
	ready := protocol.Check{Ready: true}
	node.send(t, &protocol.Update{Header: node.header("update"), Sequence: node.sequence, ObservedAt: time.Now().UTC(), Inventory: &ready})
	eventually(t, f.ready)
	node.sequence += 2
	node.send(t, &protocol.Update{Header: node.header("update"), Sequence: node.sequence, ObservedAt: time.Now().UTC(), Inventory: &ready})
	_, data, err = conn.Read(ctx)
	if err != nil {
		t.Fatal(err)
	}
	message, err = protocol.Decode(data)
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := message.(*protocol.Resync); !ok {
		t.Fatalf("expected resync: %s", data)
	}
	if f.ready() {
		t.Fatal("sequence gap left node ready")
	}
	node.snapshot(t)
	_, data, err = conn.Read(ctx)
	if err != nil {
		t.Fatal(err)
	}
	message, err = protocol.Decode(data)
	if err != nil {
		t.Fatal(err)
	}
	if ack, ok := message.(*protocol.SnapshotAck); !ok || ack.Sequence != node.sequence {
		t.Fatal("resync used the wrong observation sequence")
	}
	node.sequence++
	node.send(t, &protocol.Update{Header: node.header("update"), Sequence: node.sequence, ObservedAt: time.Now().UTC(), Inventory: &ready})
	eventually(t, f.ready)
}

func TestInvalidRetainedSnapshotIsNotAcknowledged(t *testing.T) {
	f := setup(t)
	token := f.enroll(t)
	if err := f.store.Transact(context.Background(), func(s *domain.State) error {
		s.Observation.Users = map[string]protocol.User{"prior": {UserID: "prior", CreatedAt: time.Now().UTC()}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	conn, _, err := dialAuthority(t, f, token, true)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	node := &simAuthority{conn: conn, state: simState{Users: map[string]protocol.User{}, Workloads: map[string]protocol.Workload{}}}
	node.send(t, &protocol.Hello{Type: "hello", AuthorityID: "node", StateID: "state", BootID: "boot", AgentVersion: "test", Kind: "standalone"})
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_, data, err := conn.Read(ctx)
	if err != nil {
		t.Fatal(err)
	}
	message, err := protocol.Decode(data)
	if err != nil {
		t.Fatal(err)
	}
	node.id = message.(*protocol.Welcome).ConnectionID
	node.snapshot(t)
	for {
		_, data, err = conn.Read(ctx)
		if err != nil {
			break
		}
		message, err = protocol.Decode(data)
		if err != nil {
			t.Fatal(err)
		}
		if _, ok := message.(*protocol.SnapshotAck); ok {
			t.Fatal("invalid retained history acknowledged")
		}
	}
	if ctx.Err() != nil {
		t.Fatal("invalid snapshot did not close promptly")
	}
	after, err := f.store.Read(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if after.Observation.Fault == "" || after.Observation.Users["prior"].UserID != "prior" {
		t.Fatal("fault/history not retained", after.Observation)
	}
}
