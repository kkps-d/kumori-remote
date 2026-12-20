package upstream

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
	"github.com/kkps-d/kumori-remote/node-agent/internal/linuxhost"
)

const testToken = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"

type runtimeStub struct {
	mu          sync.Mutex
	containers  map[string]agent.Container
	creates     int
	unavailable bool
	holdRemoval bool
}

func (r *runtimeStub) Inventory(context.Context) ([]agent.Container, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.unavailable {
		return nil, fmt.Errorf("Docker private error")
	}
	var out []agent.Container
	for _, v := range r.containers {
		out = append(out, v)
	}
	return out, nil
}
func (r *runtimeStub) ResolveImage(context.Context, agent.Entry) (string, error) {
	return "sha256:test", nil
}
func (r *runtimeStub) Create(_ context.Context, w agent.Workload) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.creates++
	r.containers[w.ID] = agent.Container{WorkloadID: w.ID, UserID: w.UserID, SoftwareID: w.Entry.Definition.ID, Version: w.Entry.Definition.Version, ExitCode: -1}
	return nil
}
func (r *runtimeStub) Start(_ context.Context, w agent.Workload) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	v := r.containers[w.ID]
	v.Running = true
	r.containers[w.ID] = v
	return nil
}
func (r *runtimeStub) Ready(context.Context, agent.Workload) (bool, error) { return true, nil }
func (r *runtimeStub) Remove(_ context.Context, w agent.Workload) (bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.holdRemoval {
		return false, fmt.Errorf("cleanup interrupted")
	}
	delete(r.containers, w.ID)
	return false, nil
}
func (r *runtimeStub) count() int { r.mu.Lock(); defer r.mu.Unlock(); return r.creates }

type catalogStub struct {
	entries []agent.Entry
	mu      sync.Mutex
	entry   agent.Entry
	err     error
	calls   int
	blocked <-chan struct{}
}

func (c *catalogStub) List(ctx context.Context) ([]agent.Entry, error) {
	c.mu.Lock()
	c.calls++
	e, entries, err, blocked := c.entry, c.entries, c.err, c.blocked
	c.mu.Unlock()
	if blocked != nil {
		select {
		case <-blocked:
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	if entries != nil {
		return entries, err
	}
	return []agent.Entry{e}, err
}
func entry() agent.Entry {
	return agent.Entry{Definition: agent.Definition{ID: "openarena", Version: "0.8.8", Name: "OpenArena", Description: "Arena", Platform: "Linux", Runtime: "native", Image: "registry.example.test/kumori/openarena@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", Mounts: []agent.Mount{{Purpose: "software", ContainerPath: "/opt/openarena"}, {Purpose: "player", ContainerPath: "/home/player/.openarena"}}, Launch: agent.LaunchProfile{Width: 1280, Height: 720, FPS: 60}}, Storage: agent.SoftwareStorage{Server: "127.0.0.1", Port: "2049", Export: "/openarena/0.8.8", Protocol: "nfs4", Access: "read-only"}}
}
func eventually(t *testing.T, f func() bool) {
	t.Helper()
	eventuallyWithin(t, 8*time.Second, f)
}
func eventuallyWithin(t *testing.T, timeout time.Duration, f func() bool) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if f() {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("condition did not become true")
}
func newManager(t *testing.T, r *runtimeStub, cat *catalogStub, upstream ...*agent.UpstreamConfig) (*agent.Manager, agent.Config) {
	t.Helper()
	dir := t.TempDir()
	config := agent.Config{NodeID: "test-node", StateDir: dir, ReconcileSeconds: 1, MonitorSeconds: 5, StartupSeconds: 180, StopSeconds: 15}
	if len(upstream) > 0 {
		config.Upstream = upstream[0]
	}
	store, err := linuxhost.OpenStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	m, err := agent.NewManager(config, r, cat, nil, store)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		ticker := time.NewTicker(10 * time.Millisecond)
		defer ticker.Stop()
		for {
			m.Reconcile(ctx)
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
			}
		}
	}()
	t.Cleanup(func() { cancel(); <-done })
	return m, config
}

type peerFrame struct {
	message    any
	connection *websocket.Conn
	id         string
}
type deskStub struct {
	holdReads    atomic.Bool
	releaseReads chan struct{}
	server       *httptest.Server
	frames       chan peerFrame
	connections  atomic.Int32
	ack          atomic.Bool
	service      string
	handshake    int
	mu           sync.Mutex
	conns        []*websocket.Conn
}

func newDesk(t *testing.T) *deskStub {
	t.Helper()
	d := &deskStub{frames: make(chan peerFrame, 1024), service: "front-desk", releaseReads: make(chan struct{})}
	d.ack.Store(true)
	d.server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+testToken {
			http.Error(w, "invalid", 401)
			return
		}
		d.mu.Lock()
		handshake, service := d.handshake, d.service
		d.mu.Unlock()
		if handshake != 0 {
			http.Error(w, "rejected", handshake)
			return
		}
		conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{Subprotocols: []string{protocol.Subprotocol}})
		if err != nil {
			return
		}
		defer conn.CloseNow()
		d.mu.Lock()
		d.conns = append(d.conns, conn)
		d.mu.Unlock()
		id := fmt.Sprintf("connection-%d", d.connections.Add(1))
		ctx := r.Context()
		_, data, err := conn.Read(ctx)
		if err != nil {
			return
		}
		hello, err := protocol.Decode(data)
		if err != nil {
			return
		}
		d.frames <- peerFrame{message: hello, connection: conn, id: id}
		_ = writeMessage(ctx, conn, &protocol.Welcome{Header: protocol.Header{Type: "welcome", ConnectionID: id}, FrontDeskID: service})
		for {
			if d.holdReads.Load() {
				<-d.releaseReads
			}
			_, data, err := conn.Read(ctx)
			if err != nil {
				return
			}
			message, err := protocol.Decode(data)
			if err != nil {
				t.Error(err)
				return
			}
			if end, ok := message.(*protocol.SnapshotEnd); ok && d.ack.Load() {
				identity := end.SnapshotIdentity
				identity.Type = "snapshot.ack"
				if err := writeMessage(ctx, conn, &protocol.SnapshotAck{SnapshotIdentity: identity}); err != nil {
					return
				}
			}
			select {
			case d.frames <- peerFrame{message: message, connection: conn, id: id}:
			case <-ctx.Done():
				return
			}
		}
	}))
	t.Cleanup(func() {
		close(d.releaseReads)
		d.mu.Lock()
		for _, conn := range d.conns {
			conn.CloseNow()
		}
		d.mu.Unlock()
		d.server.Close()
	})
	return d
}
func (d *deskStub) await(t *testing.T, match func(any) bool) peerFrame {
	t.Helper()
	timer := time.NewTimer(8 * time.Second)
	defer timer.Stop()
	for {
		select {
		case f := <-d.frames:
			if match(f.message) {
				return f
			}
		case <-timer.C:
			t.Fatal("expected management frame not received")
			return peerFrame{}
		}
	}
}
func (d *deskStub) fresh(t *testing.T) peerFrame {
	return d.await(t, func(v any) bool { u, ok := v.(*protocol.Update); return ok && u.Inventory != nil })
}
func runClient(t *testing.T, m *agent.Manager, config agent.Config, d *deskStub, configure ...func(*Client)) *Client {
	t.Helper()
	tokenFile := filepath.Join(t.TempDir(), "credential")
	if err := os.WriteFile(tokenFile, []byte(testToken), 0600); err != nil {
		t.Fatal(err)
	}
	config.Upstream = &agent.UpstreamConfig{URL: "ws" + strings.TrimPrefix(d.server.URL, "http") + protocol.Endpoint, FrontDeskID: "front-desk", CredentialFile: tokenFile}
	c, err := New(config, m)
	if err != nil {
		t.Fatal(err)
	}
	c.retryUnit = 10 * time.Millisecond
	c.publishInterval = 50 * time.Millisecond
	for _, setup := range configure {
		setup(c)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { defer close(done); c.Run(ctx) }()
	t.Cleanup(func() { cancel(); <-done })
	return c
}
func play(id, connection string) protocol.CommandMessage {
	revision, _ := agent.CatalogRevision([]agent.Entry{entry()})
	return protocol.CommandMessage{Header: protocol.Header{Type: "command", ConnectionID: connection}, Operation: protocol.Play, Command: protocol.Command{CommandID: id, WorkloadID: "work-" + id, UserID: "alice", SoftwareID: "openarena", SoftwareVersion: "0.8.8", CatalogRevision: revision, ExpiresAt: time.Now().UTC().Add(time.Minute)}}
}
func send(t *testing.T, f peerFrame, v any) {
	t.Helper()
	if err := writeMessage(context.Background(), f.connection, v); err != nil {
		t.Fatal(err)
	}
}
func result(t *testing.T, d *deskStub, id string) *protocol.Result {
	t.Helper()
	return d.await(t, func(v any) bool { r, ok := v.(*protocol.Result); return ok && r.CommandID == id }).message.(*protocol.Result)
}

func TestRemoteAdmissionLookupAndReconnect(t *testing.T) {
	r := &runtimeStub{containers: map[string]agent.Container{}}
	m, config := newManager(t, r, &catalogStub{entry: entry()})
	d := newDesk(t)
	runClient(t, m, config, d)
	hello := d.await(t, func(v any) bool { _, ok := v.(*protocol.Hello); return ok }).message.(*protocol.Hello)
	if hello.AuthorityID != config.NodeID || hello.StateID != m.StateID() || hello.Kind != "standalone" {
		t.Fatal(hello)
	}
	f := d.fresh(t)
	command := play("launch", f.id)
	send(t, f, &command)
	first := result(t, d, "launch")
	if first.Outcome != protocol.Accepted {
		t.Fatal(first)
	}
	eventually(t, func() bool { s := m.Snapshot(); return len(s.Workloads) == 1 && s.Workloads[0].State == "running" })
	command.Command.ExpiresAt = time.Now().UTC().Add(-time.Hour)
	send(t, f, &command)
	if again := result(t, d, "launch"); again.Outcome != first.Outcome || again.WorkloadID != first.WorkloadID {
		t.Fatal(again)
	}
	conflict := command
	conflict.Command.UserID = "bob"
	send(t, f, &conflict)
	if result(t, d, "launch").Code != protocol.CommandConflict {
		t.Fatal("conflicting retry accepted")
	}
	f.connection.CloseNow()
	f = d.fresh(t)
	send(t, f, &protocol.Lookup{Header: protocol.Header{Type: "lookup", ConnectionID: f.id}, RequestID: "recovery", CommandIDs: []string{"launch", "missing"}})
	lookup := d.await(t, func(v any) bool { _, ok := v.(*protocol.LookupResult); return ok }).message.(*protocol.LookupResult)
	if lookup.Results[0].Status != "accepted" || lookup.Results[1].Status != "unknown" || r.count() != 1 {
		t.Fatal(lookup, r.count())
	}
	stop := protocol.CommandMessage{Header: protocol.Header{Type: "command", ConnectionID: f.id}, Operation: protocol.Stop, Command: protocol.Command{CommandID: "stop", WorkloadID: first.WorkloadID, ExpiresAt: time.Now().UTC().Add(time.Minute)}}

	sawStopped := false
	observeStopped := func(v any) bool {
		update, ok := v.(*protocol.Update)
		if ok {
			for _, w := range update.Workloads {
				if w.WorkloadID == first.WorkloadID && w.State == "stopped" {
					sawStopped = true
				}
			}
		}
		return sawStopped
	}
	send(t, f, &stop)
	// Execution observations may precede command results; do not discard either.
	reply := d.await(t, func(v any) bool {
		observeStopped(v)
		result, ok := v.(*protocol.Result)
		return ok && result.CommandID == "stop"
	}).message.(*protocol.Result)
	if reply.Outcome != protocol.Accepted {
		t.Fatal("stop rejected")
	}
	if !sawStopped {
		d.await(t, observeStopped)
	}

}

func TestRejectedOutcomeAndLookupBarrier(t *testing.T) {
	r := &runtimeStub{containers: map[string]agent.Container{}}
	cat := &catalogStub{entry: entry()}
	m, config := newManager(t, r, cat)
	d := newDesk(t)
	runClient(t, m, config, d)
	f := d.fresh(t)
	bad := play("stale", f.id)
	bad.Command.CatalogRevision = "old"
	send(t, f, &bad)
	if result(t, d, "stale").Code != protocol.CatalogChanged {
		t.Fatal("stale catalog accepted")
	}
	send(t, f, &bad)
	if result(t, d, "stale").Code != protocol.CatalogChanged {
		t.Fatal("negative outcome changed")
	}
	blocked := make(chan struct{})
	cat.mu.Lock()
	cat.blocked = blocked
	cat.mu.Unlock()
	command := play("blocked", f.id)
	send(t, f, &command)
	send(t, f, &protocol.Lookup{Header: protocol.Header{Type: "lookup", ConnectionID: f.id}, RequestID: "barrier", CommandIDs: []string{"blocked"}})
	time.Sleep(30 * time.Millisecond)
	close(blocked)
	if result(t, d, "blocked").Outcome != protocol.Accepted {
		t.Fatal("launch rejected")
	}
	lookup := d.await(t, func(v any) bool { _, ok := v.(*protocol.LookupResult); return ok }).message.(*protocol.LookupResult)
	if lookup.Results[0].Status != "accepted" {
		t.Fatal("lookup overtook admission", lookup)
	}
}

func TestIdentityAndAuthenticationPause(t *testing.T) {
	for _, status := range []int{0, 401, 403, 426} {
		t.Run(fmt.Sprint(status), func(t *testing.T) {
			m, config := newManager(t, &runtimeStub{containers: map[string]agent.Container{}}, &catalogStub{entry: entry()})
			d := newDesk(t)
			d.mu.Lock()
			d.handshake = status
			if status == 0 {
				d.service = "wrong-front-desk"
			}
			d.mu.Unlock()
			runClient(t, m, config, d)
			eventually(t, func() bool { return m.Snapshot().Upstream.State == "paused" })
			time.Sleep(40 * time.Millisecond)
			if d.connections.Load() > 1 {
				t.Fatal("authentication rejection retried")
			}
			if _, err := m.CreateUser("local", "Local"); err != nil {
				t.Fatal("remote failure broke local control", err)
			}
		})
	}
}

func TestSnapshotAckTimeoutAndResync(t *testing.T) {
	m, config := newManager(t, &runtimeStub{containers: map[string]agent.Container{}}, &catalogStub{entry: entry()})
	d := newDesk(t)
	d.ack.Store(false)
	runClient(t, m, config, d, func(c *Client) { c.ackTimeout = 50 * time.Millisecond })
	d.await(t, func(v any) bool { _, ok := v.(*protocol.SnapshotEnd); return ok })
	d.ack.Store(true)
	f := d.fresh(t)
	if d.connections.Load() < 2 {
		t.Fatal("missing acknowledgement did not reconnect")
	}
	send(t, f, &protocol.Resync{Header: protocol.Header{Type: "resync", ConnectionID: f.id}})
	begin := d.await(t, func(v any) bool { _, ok := v.(*protocol.SnapshotBegin); return ok }).message.(*protocol.SnapshotBegin)
	if begin.ConnectionID != f.id || begin.Sequence < 3 {
		t.Fatal("resync reset the connection sequence", begin)
	}
	d.fresh(t)
}

func TestMalformedFramePausesAndFences(t *testing.T) {
	m, config := newManager(t, &runtimeStub{containers: map[string]agent.Container{}}, &catalogStub{entry: entry()})
	d := newDesk(t)
	runClient(t, m, config, d)
	f := d.fresh(t)
	if err := f.connection.Write(context.Background(), websocket.MessageText, []byte(`{"type":"resync","connectionId":"wrong"}`)); err != nil {
		t.Fatal(err)
	}
	eventually(t, func() bool { return m.Snapshot().Upstream.State == "paused" })
	if _, err := m.CreateUser("still-local", "Local"); err != nil {
		t.Fatal(err)
	}
}

func TestCredentialPrivacyAndBackoff(t *testing.T) {
	path := filepath.Join(t.TempDir(), "token")
	for _, mode := range []os.FileMode{0644, 0600} {
		if err := os.WriteFile(path, []byte(testToken), mode); err != nil {
			t.Fatal(err)
		}
		if err := os.Chmod(path, mode); err != nil {
			t.Fatal(err)
		}
		_, err := ReadCredential(path)
		if (err == nil) != (mode == 0600) {
			t.Fatal(mode, err)
		}
	}
	if _, err := ReadCredential(filepath.Dir(path)); err == nil {
		t.Fatal("directory credential accepted")
	}
	for attempt := 0; attempt < 10; attempt++ {
		d := backoff(attempt, time.Second)
		base := min(time.Duration(1<<min(attempt, 5))*time.Second, 30*time.Second)
		if d < base || d > min(base+base/5, 30*time.Second) {
			t.Fatal(d)
		}
	}
}

func TestSnapshotPaginationAndDeltaOrdering(t *testing.T) {
	now := time.Now().UTC()
	o := agent.Observation{ObservedAt: now, Catalog: []protocol.CatalogEntry{}, CatalogStatus: protocol.CatalogStatus{Available: false}, Inventory: protocol.Check{Ready: true}}
	for i := 0; i < 260; i++ {
		o.Users = append(o.Users, protocol.User{UserID: fmt.Sprintf("u-%03d", i), DisplayName: "User", CreatedAt: now, UpdatedAt: now})
	}
	b, _, err := snapshot(o, "connection", 1)
	if err != nil {
		t.Fatal(err)
	}
	if len(b.frames) != 5 {
		t.Fatal("expected begin, three pages and end", len(b.frames))
	}
	expected := 0
	for _, f := range b.frames {
		message, err := protocol.Decode(f)
		if err != nil {
			t.Fatal(err)
		}
		if p, ok := message.(*protocol.SnapshotPage); ok {
			if p.Offset != expected {
				t.Fatal(p.Offset, expected)
			}
			expected += len(p.Items)
		}
	}
	o.Workloads = []protocol.Workload{{WorkloadID: "work", UserID: o.Users[0].UserID, SoftwareID: "openarena", SoftwareVersion: "0.8.8", State: "starting", Display: protocol.Display{Width: 1280, Height: 720, FPS: 60}, CreatedAt: now, UpdatedAt: now}}
	delta, _, err := updates(agent.Observation{}, o, "connection", 1, true)
	if err != nil {
		t.Fatal(err)
	}
	sawUser := false
	for _, f := range delta.frames {
		var u protocol.Update
		if err := json.Unmarshal(f, &u); err != nil {
			t.Fatal(err)
		}
		if len(u.Users) > 0 {
			sawUser = true
		}
		if len(u.Workloads) > 0 && !sawUser {
			t.Fatal("workloads sent before users")
		}
	}
}

func TestCatalogChangesRequireSnapshotAndFailuresRetainEntries(t *testing.T) {
	cat := &catalogStub{entry: entry()}
	m, config := newManager(t, &runtimeStub{containers: map[string]agent.Container{}}, cat)
	d := newDesk(t)
	runClient(t, m, config, d)
	f := d.fresh(t)
	old := m.Observation().CatalogStatus.Revision
	cat.mu.Lock()
	cat.entry.Definition.Launch.FPS = 55
	cat.mu.Unlock()
	if _, err := m.ListCatalog(context.Background()); err != nil {
		t.Fatal(err)
	}
	begin := d.await(t, func(v any) bool {
		b, ok := v.(*protocol.SnapshotBegin)
		return ok && b.ConnectionID == f.id && b.CatalogStatus.Revision != old
	}).message.(*protocol.SnapshotBegin)
	if begin.Counts.Catalog != 1 || begin.Sequence <= 1 {
		t.Fatal(begin)
	}
	d.fresh(t)
	cat.mu.Lock()
	cat.err = fmt.Errorf("secret catalog credential")
	cat.mu.Unlock()
	_, _ = m.ListCatalog(context.Background())
	status := d.await(t, func(v any) bool {
		u, ok := v.(*protocol.Update)
		return ok && u.CatalogStatus != nil && !u.CatalogStatus.Available
	}).message.(*protocol.Update).CatalogStatus
	if status.Revision != begin.CatalogStatus.Revision || strings.Contains(status.Reason, "secret") {
		t.Fatal(status)
	}
}

func TestDisconnectFencesBlockedPlayAndLookupDoesNotInventAcceptance(t *testing.T) {
	cat := &catalogStub{entry: entry()}
	r := &runtimeStub{containers: map[string]agent.Container{}}
	m, config := newManager(t, r, cat)
	d := newDesk(t)
	runClient(t, m, config, d)
	f := d.fresh(t)
	blocked := make(chan struct{})
	cat.mu.Lock()
	cat.blocked = blocked
	priorCalls := cat.calls
	cat.mu.Unlock()
	cmd := play("fenced", f.id)
	send(t, f, &cmd)
	eventually(t, func() bool { cat.mu.Lock(); defer cat.mu.Unlock(); return cat.calls > priorCalls })
	f.connection.CloseNow()
	// Closing the socket cancels and fences admission before allowing the fetch.
	eventually(t, func() bool { return d.connections.Load() > 1 })
	close(blocked)
	f = d.fresh(t)
	send(t, f, &protocol.Lookup{Header: protocol.Header{Type: "lookup", ConnectionID: f.id}, RequestID: "fenced-history", CommandIDs: []string{"fenced"}})
	lookup := d.await(t, func(v any) bool { _, ok := v.(*protocol.LookupResult); return ok }).message.(*protocol.LookupResult)
	if lookup.Results[0].Status != "unknown" || r.count() != 0 {
		t.Fatal("old socket launched after fencing", lookup)
	}
}

func TestInterruptedCleanupAndDockerOutageRemainVisible(t *testing.T) {
	r := &runtimeStub{containers: map[string]agent.Container{}}
	m, config := newManager(t, r, &catalogStub{entry: entry()})
	d := newDesk(t)
	runClient(t, m, config, d)
	f := d.fresh(t)
	cmd := play("cleanup", f.id)
	send(t, f, &cmd)
	accepted := result(t, d, "cleanup")
	eventually(t, func() bool { return m.Snapshot().Workloads[0].State == "running" })
	r.mu.Lock()
	r.unavailable = true
	r.mu.Unlock()
	d.await(t, func(v any) bool { u, ok := v.(*protocol.Update); return ok && u.Inventory != nil && !u.Inventory.Ready })
	r.mu.Lock()
	r.unavailable = false
	r.holdRemoval = true
	r.mu.Unlock()
	stop := protocol.CommandMessage{Header: protocol.Header{Type: "command", ConnectionID: f.id}, Operation: protocol.Stop, Command: protocol.Command{CommandID: "cleanup-stop", WorkloadID: accepted.WorkloadID, ExpiresAt: time.Now().UTC().Add(time.Minute)}}
	send(t, f, &stop)
	if result(t, d, "cleanup-stop").Outcome != protocol.Accepted {
		t.Fatal("Stop rejected")
	}
	eventually(t, func() bool { return m.Snapshot().Workloads[0].State == "stopping" })
	eventually(t, func() bool { return m.Snapshot().Inventory.Ready })
	cmd = play("replacement", f.id)
	send(t, f, &cmd)
	if result(t, d, "replacement").WorkloadID != accepted.WorkloadID {
		t.Fatal("cleanup released player lock")
	}
	r.mu.Lock()
	r.holdRemoval = false
	r.mu.Unlock()
	eventually(t, func() bool { return m.Snapshot().Workloads[0].State == "stopped" })
}

func TestOversizedAndBinaryFramesPause(t *testing.T) {
	for _, oversized := range []bool{false, true} {
		t.Run(fmt.Sprint(oversized), func(t *testing.T) {
			m, config := newManager(t, &runtimeStub{containers: map[string]agent.Container{}}, &catalogStub{entry: entry()})
			d := newDesk(t)
			runClient(t, m, config, d)
			f := d.fresh(t)
			kind := websocket.MessageBinary
			data := []byte("unsupported")
			if oversized {
				kind = websocket.MessageText
				data = []byte(`{"type":"resync","connectionId":"` + f.id + `","padding":"` + strings.Repeat("x", protocol.MaxMessageBytes) + `"}`)
			}
			ctx, cancel := context.WithTimeout(context.Background(), time.Second)
			defer cancel()
			_ = f.connection.Write(ctx, kind, data)
			eventually(t, func() bool { return m.Snapshot().Upstream.State == "paused" })
		})
	}
}

func TestHeartbeatRecoversFromUnresponsivePeer(t *testing.T) {
	m, config := newManager(t, &runtimeStub{containers: map[string]agent.Container{}}, &catalogStub{entry: entry()})
	d := newDesk(t)
	runClient(t, m, config, d, func(c *Client) { c.pingInterval = 30 * time.Millisecond; c.pongTimeout = 60 * time.Millisecond })
	d.fresh(t)
	d.holdReads.Store(true)
	eventually(t, func() bool { return d.connections.Load() > 1 })
	if !m.Snapshot().Inventory.Ready {
		t.Fatal("heartbeat failure changed local readiness")
	}
}

func TestTLSVerificationAndRedirectCredentialIsolation(t *testing.T) {
	for _, trusted := range []bool{false, true} {
		t.Run(fmt.Sprintf("trusted=%v", trusted), func(t *testing.T) {
			m, config := newManager(t, &runtimeStub{containers: map[string]agent.Container{}}, &catalogStub{entry: entry()})
			accepted := make(chan protocol.Hello, 1)
			server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{Subprotocols: []string{protocol.Subprotocol}})
				if err != nil {
					return
				}
				defer conn.CloseNow()
				_, data, err := conn.Read(r.Context())
				if err != nil {
					return
				}
				message, err := protocol.Decode(data)
				if err != nil {
					return
				}
				accepted <- *message.(*protocol.Hello)
				_ = writeMessage(r.Context(), conn, &protocol.Welcome{Header: protocol.Header{Type: "welcome", ConnectionID: "tls-connection"}, FrontDeskID: "front-desk"})
				for {
					_, _, err := conn.Read(r.Context())
					if err != nil {
						return
					}
				}
			}))
			defer server.Close()
			tokenPath := filepath.Join(t.TempDir(), "token")
			_ = os.WriteFile(tokenPath, []byte(testToken), 0600)
			config.Upstream = &agent.UpstreamConfig{URL: "wss" + strings.TrimPrefix(server.URL, "https") + protocol.Endpoint, FrontDeskID: "front-desk", CredentialFile: tokenPath}
			client, err := New(config, m)
			if err != nil {
				t.Fatal(err)
			}
			if trusted {
				client.httpClient = server.Client()
			}
			ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
			defer cancel()
			ready := make(chan struct{})
			close(ready)
			_, err = client.connect(ctx, testToken, ready)
			select {
			case hello := <-accepted:
				if !trusted || hello.StateID != m.StateID() {
					t.Fatal("TLS identity validation failed")
				}
			default:
				if trusted {
					t.Fatal("trusted WSS handshake failed", err)
				}
			}
		})
	}
	targetHits := atomic.Int32{}
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { targetHits.Add(1) }))
	defer target.Close()
	redirect := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, target.URL, http.StatusTemporaryRedirect)
	}))
	defer redirect.Close()
	m, config := newManager(t, &runtimeStub{containers: map[string]agent.Container{}}, &catalogStub{entry: entry()})
	d := newDesk(t)
	d.server.Close()
	d.server = redirect
	runClient(t, m, config, d)
	eventually(t, func() bool { return m.Snapshot().Upstream.State == "paused" })
	if targetHits.Load() != 0 {
		t.Fatal("upstream credentials followed redirect")
	}
}

func TestInvalidAcknowledgementAndEarlyCommandPause(t *testing.T) {
	for _, earlyCommand := range []bool{false, true} {
		t.Run(fmt.Sprint(earlyCommand), func(t *testing.T) {
			r := &runtimeStub{containers: map[string]agent.Container{}}
			m, config := newManager(t, r, &catalogStub{entry: entry()})
			d := newDesk(t)
			d.ack.Store(false)
			runClient(t, m, config, d)
			f := d.await(t, func(v any) bool { _, ok := v.(*protocol.SnapshotEnd); return ok })
			if earlyCommand {
				cmd := play("too-early", f.id)
				send(t, f, &cmd)
			} else {
				identity := f.message.(*protocol.SnapshotEnd).SnapshotIdentity
				identity.Type = "snapshot.ack"
				identity.SnapshotID = "wrong-snapshot"
				send(t, f, &protocol.SnapshotAck{SnapshotIdentity: identity})
			}
			eventually(t, func() bool { return m.Snapshot().Upstream.State == "paused" })
			if r.count() != 0 {
				t.Fatal("command accepted before synchronization")
			}
		})
	}
}

func TestSlowSnapshotConsumerReconnectsWithoutBlockingLocalControl(t *testing.T) {
	cat := &catalogStub{}
	for i := 0; i < 80; i++ {
		e := entry()
		e.Definition.ID = fmt.Sprintf("game-%03d", i)
		e.Definition.Description = strings.Repeat("x", 128000)
		cat.entries = append(cat.entries, e)
	}
	m, config := newManager(t, &runtimeStub{containers: map[string]agent.Container{}}, cat)
	d := newDesk(t)
	d.holdReads.Store(true)
	runClient(t, m, config, d, func(c *Client) { c.writeTimeout = 100 * time.Millisecond })
	// The reader stops before the large snapshot, eventually filling the socket's
	// buffers. The application writer must time out rather than retain its queue.
	eventuallyWithin(t, 30*time.Second, func() bool { return d.connections.Load() > 1 })
	if _, err := m.CreateUser("operator", "Local operator"); err != nil {
		t.Fatal("slow peer blocked local control", err)
	}
}

func TestSnapshotOverflowNeverTruncatesRecords(t *testing.T) {
	now := time.Now().UTC()
	o := agent.Observation{ObservedAt: now, Inventory: protocol.Check{Ready: true}}
	large := protocol.CatalogEntry{SoftwareID: "large", SoftwareVersion: "initial", SoftwareName: "Large", Description: strings.Repeat("x", protocol.MaxPageBytes), SoftwarePlatform: "Linux", ExecutionEnvironment: "native", LaunchDefaults: protocol.Display{Width: 1280, Height: 720, FPS: 60}}
	o.Catalog = []protocol.CatalogEntry{large}
	o.CatalogStatus = protocol.CatalogStatus{Available: true, Revision: "revision", ObservedAt: &now}
	if _, _, err := snapshot(o, "connection", 1); err == nil {
		t.Fatal("oversized item was silently omitted or transmitted")
	}
	large.Description = strings.Repeat("x", 128000)
	o.Catalog = nil
	for i := 0; i < 270; i++ {
		e := large
		e.SoftwareID = fmt.Sprintf("game-%03d", i)
		o.Catalog = append(o.Catalog, e)
	}
	if _, _, err := snapshot(o, "connection", 1); err == nil {
		t.Fatal("oversized complete history was truncated")
	}
}

func TestCommandsDuringResyncRetainAdmission(t *testing.T) {
	for _, trigger := range []string{"requested", "catalog"} {
		t.Run(trigger, func(t *testing.T) {
			cat := &catalogStub{entry: entry()}
			m, config := newManager(t, &runtimeStub{containers: map[string]agent.Container{}}, cat)
			d := newDesk(t)
			runClient(t, m, config, d)
			f := d.fresh(t)
			d.ack.Store(false)
			if trigger == "catalog" {
				cat.mu.Lock()
				cat.entry.Definition.Launch.FPS = 55
				cat.mu.Unlock()
				if _, err := m.ListCatalog(context.Background()); err != nil {
					t.Fatal(err)
				}
			} else {
				send(t, f, &protocol.Resync{Header: protocol.Header{Type: "resync", ConnectionID: f.id}})
			}
			end := d.await(t, func(v any) bool { _, ok := v.(*protocol.SnapshotEnd); return ok }).message.(*protocol.SnapshotEnd)
			send(t, f, &protocol.CommandMessage{Header: protocol.Header{Type: "command", ConnectionID: f.id}, Operation: protocol.Stop, Command: protocol.Command{CommandID: "resync-stop", WorkloadID: "missing", ExpiresAt: time.Now().UTC().Add(time.Minute)}})
			if result(t, d, "resync-stop").Code != protocol.WorkloadNotFound {
				t.Fatal("resync Stop was not admitted")
			}
			command := play("resync-play", f.id)
			command.Command.CatalogRevision = m.Observation().CatalogStatus.Revision
			send(t, f, command)
			if result(t, d, "resync-play").Outcome != protocol.Accepted {
				t.Fatal("resync Play was not admitted")
			}
			identity := end.SnapshotIdentity
			identity.Type = "snapshot.ack"
			send(t, f, &protocol.SnapshotAck{SnapshotIdentity: identity})
			d.fresh(t)
			if d.connections.Load() != 1 || m.Snapshot().Upstream.State == "paused" {
				t.Fatal("resync command replaced/paused the connection")
			}
		})
	}
}

func TestTransientConnectionErrorRetriesInsteadOfPausing(t *testing.T) {
	m, config := newManager(t, &runtimeStub{containers: map[string]agent.Container{}}, &catalogStub{entry: entry()})
	d := newDesk(t)
	runClient(t, m, config, d)
	f := d.fresh(t)
	send(t, f, &protocol.Error{Type: "error", ConnectionID: f.id, Code: protocol.ErrorUnavailable, Message: "temporarily unavailable"})
	next := d.fresh(t)
	if next.id == f.id || m.Snapshot().Upstream.State == "paused" {
		t.Fatal("transient connection error paused management")
	}
}
