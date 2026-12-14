package server

import (
	"context"
	"encoding/json"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
	"github.com/kkps-d/kumori-remote/front-desk/internal/sqlstore"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"
)

func createLaunch(t *testing.T, f *fixtureServer, player *browser, key string) domain.Intent {
	t.Helper()
	data := player.expect(t, "POST", "/api/v1/play", key, launchBody(t, player), 202)
	var workload playerWorkload
	if err := json.Unmarshal(data, &workload); err != nil {
		t.Fatal(err)
	}
	return domain.Intent{ID: workload.ID, Status: workload.Status}
}
func intentStatus(f *fixtureServer, id, status string) bool {
	state, err := f.store.Read(context.Background())
	return err == nil && state.Intents[id].Status == status
}
func TestLostResultAndBothServiceRestartsKeepOneWorkload(t *testing.T) {
	f := setup(t)
	f.account(t, "alice", "save-id")
	token := f.enroll(t)
	path := filepath.Join(t.TempDir(), "ledger.json")
	node := startAuthority(t, f, token, path)
	eventually(t, f.ready)
	node.mu.Lock()
	node.dropResults = true
	node.mu.Unlock()
	player := newBrowser(t, f.http.URL, "alice")
	intent := createLaunch(t, f, player, "first")
	eventually(t, func() bool { return intentStatus(f, intent.ID, "accepted") })
	node.conn.CloseNow()
	eventually(t, func() bool { return !f.ready() })
	state, _ := f.store.Read(context.Background())
	serviceID := state.ServiceID
	f.app.Close()
	f.http.Close()
	if err := f.store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err := sqlstore.Open(f.directory)
	if err != nil {
		t.Fatal(err)
	}
	app, err := New(store, Config{Origin: "http://127.0.0.1:8080", StateDirectory: f.directory, Development: true})
	if err != nil {
		t.Fatal(err)
	}
	f.store = store
	f.app = app
	f.http = httptest.NewServer(app.Handler())
	player.url = f.http.URL
	// Sessions survive, but node observations remain offline until fresh sync.
	player.expect(t, "GET", "/api/v1/auth/session", "", nil, 200)
	if f.ready() {
		t.Fatal("node ready before reconnect")
	}
	retry := createLaunch(t, f, player, "first")
	if retry.ID != intent.ID {
		t.Fatal("restart minted a replacement attempt")
	}
	recovered := startAuthority(t, f, token, path)
	eventually(t, f.ready)
	eventually(t, func() bool {
		state, _ := f.store.Read(context.Background())
		for _, command := range state.Commands {
			if command.Operation == protocol.Play {
				return command.Result != nil
			}
		}
		return false
	})
	state, _ = f.store.Read(context.Background())
	if state.ServiceID != serviceID || len(state.Intents) != 1 || len(state.Commands) != 1 {
		t.Fatal("front-desk restart lost durable identity or intent")
	}
	recovered.mu.Lock()
	count := len(recovered.state.Workloads)
	recovered.mu.Unlock()
	if count != 1 {
		t.Fatal("node restart relaunched a game")
	}
}
func TestOfflineStopDeliveredAfterReconciliation(t *testing.T) {
	f := setup(t)
	f.account(t, "alice", "save-id")
	token := f.enroll(t)
	path := filepath.Join(t.TempDir(), "ledger.json")
	node := startAuthority(t, f, token, path)
	eventually(t, f.ready)
	player := newBrowser(t, f.http.URL, "alice")
	intent := createLaunch(t, f, player, "first")
	eventually(t, func() bool { return intentStatus(f, intent.ID, "accepted") })
	node.conn.CloseNow()
	eventually(t, func() bool { return !f.ready() })
	player.expect(t, "POST", "/api/v1/play", "offline-play", launchBody(t, player), 409)
	player.expect(t, "POST", "/api/v1/workloads/"+intent.ID+"/stop", "offline-stop", map[string]any{}, 202)
	if !intentStatus(f, intent.ID, "pendingStop") {
		t.Fatal("offline stop did not persist intent")
	}
	startAuthority(t, f, token, path)
	eventually(t, func() bool { return intentStatus(f, intent.ID, "stopped") })
}
func TestUncertainPlayCancellationUsesLookupBarrier(t *testing.T) {
	f := setup(t)
	f.account(t, "alice", "save-id")
	token := f.enroll(t)
	node := startAuthority(t, f, token, filepath.Join(t.TempDir(), "ledger.json"))
	eventually(t, f.ready)
	node.mu.Lock()
	node.holdCommands = true
	node.mu.Unlock()
	player := newBrowser(t, f.http.URL, "alice")
	intent := createLaunch(t, f, player, "first")
	select {
	case <-node.received:
	case <-time.After(3 * time.Second):
		t.Fatal("Play not dispatched")
	}
	player.expect(t, "POST", "/api/v1/workloads/"+intent.ID+"/stop", "cancel", map[string]any{}, 202)
	// Advance only the scheduler's last-write timestamp, preserving command expiry.
	f.app.mu.Lock()
	for id := range f.app.link.sent {
		f.app.link.sent[id] = time.Now().Add(-protocol.ResultWait)
	}
	f.app.mu.Unlock()
	eventually(t, func() bool { return intentStatus(f, intent.ID, "cancelled") })
	node.mu.Lock()
	defer node.mu.Unlock()
	if len(node.state.Workloads) != 0 || len(node.state.Results) != 0 {
		t.Fatal("cancelled Play was accepted")
	}
	select {
	case command := <-node.received:
		t.Fatalf("cancelled Play resent: %+v", command)
	default:
	}
}
func TestMissingAcceptedLedgerBecomesRecoveryFault(t *testing.T) {
	f := setup(t)
	f.account(t, "alice", "save-id")
	token := f.enroll(t)
	path := filepath.Join(t.TempDir(), "ledger.json")
	node := startAuthority(t, f, token, path)
	eventually(t, f.ready)
	player := newBrowser(t, f.http.URL, "alice")
	intent := createLaunch(t, f, player, "first")
	eventually(t, func() bool { return intentStatus(f, intent.ID, "accepted") })
	node.conn.CloseNow()
	eventually(t, func() bool { return !f.ready() })
	node.mu.Lock()
	node.state.Results = map[string]protocol.Result{}
	if err := node.save(); err != nil {
		t.Fatal(err)
	}
	node.mu.Unlock()
	startAuthority(t, f, token, path)
	eventually(t, func() bool {
		state, _ := f.store.Read(context.Background())
		return state.Observation.Fault != ""
	})
	player.expect(t, "POST", "/api/v1/play", "no-relaunch", launchBody(t, player), 409)
	if !intentStatus(f, intent.ID, "recoveryFault") {
		t.Fatal("accepted attempt was not held for recovery")
	}
}
func TestExpiredStopReplacedWithNewIDForSameKnownWorkload(t *testing.T) {
	f := setup(t)
	f.account(t, "alice", "save-id")
	token := f.enroll(t)
	path := filepath.Join(t.TempDir(), "ledger.json")
	node := startAuthority(t, f, token, path)
	eventually(t, f.ready)
	player := newBrowser(t, f.http.URL, "alice")
	intent := createLaunch(t, f, player, "first")
	eventually(t, func() bool { return intentStatus(f, intent.ID, "accepted") })
	node.conn.CloseNow()
	eventually(t, func() bool { return !f.ready() })
	player.expect(t, "POST", "/api/v1/workloads/"+intent.ID+"/stop", "stop", map[string]any{}, 202)
	err := f.store.Transact(context.Background(), func(s *domain.State) error {
		s.Commands["expired-stop"] = domain.Dispatch{ID: "expired-stop", IntentID: intent.ID, Operation: protocol.Stop, SentAt: time.Now().Add(-time.Hour), Command: protocol.Command{CommandID: "expired-stop", WorkloadID: intent.ID, ExpiresAt: time.Now().Add(-time.Minute)}}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	recovered := startAuthority(t, f, token, path)
	eventually(t, func() bool { return intentStatus(f, intent.ID, "stopped") })
	select {
	case command := <-recovered.received:
		if command.Operation != protocol.Stop || command.Command.CommandID == "expired-stop" || command.Command.WorkloadID != intent.ID {
			t.Fatalf("unsafe replacement: %+v", command)
		}
	case <-time.After(time.Second):
		t.Fatal("replacement Stop not dispatched")
	}
}
