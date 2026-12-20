package server

import (
	"context"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
	"github.com/kkps-d/kumori-remote/front-desk/internal/sqlstore"
)

func TestStreamerHTTPWSSFencingRestartAndRevocation(t *testing.T) {
	f := setup(t)
	f.account(t, "alice", "save")
	authorityToken := f.enroll(t)
	node := startAuthority(t, f, authorityToken, filepath.Join(t.TempDir(), "ledger.json"))
	eventually(t, f.ready)
	workload := protocol.Workload{WorkloadID: "game", UserID: "save", SoftwareID: "openarena", SoftwareVersion: "1", State: "starting", CreatedAt: time.Now().UTC()}
	if err := f.store.Transact(context.Background(), func(s *domain.State) error { s.Observation.Workloads["game"] = workload; return nil }); err != nil {
		t.Fatal(err)
	}
	token := strings.Repeat("a", 64)
	upload := func(auth, connection, digest string, want int) {
		t.Helper()
		request, _ := http.NewRequest("PUT", f.http.URL+"/api/v1/authority/streamers/game", strings.NewReader(`{"tokenHash":"`+digest+`"}`))
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("Authorization", "Bearer "+auth)
		request.Header.Set("X-Kumori-Connection-Id", connection)
		response, err := http.DefaultClient.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		defer response.Body.Close()
		if response.StatusCode != want {
			t.Fatalf("publication got %d want %d", response.StatusCode, want)
		}
	}
	dial := func(secret string, want int) *websocket.Conn {
		t.Helper()
		ctx, cancel := context.WithTimeout(context.Background(), time.Second)
		defer cancel()
		conn, response, err := websocket.Dial(ctx, strings.Replace(f.http.URL, "http://", "ws://", 1)+"/api/agents/connect/game", &websocket.DialOptions{HTTPHeader: http.Header{"Authorization": []string{"Bearer " + secret}}})
		if want == 101 {
			if err != nil {
				t.Fatal(err)
			}
			return conn
		}
		if conn != nil {
			conn.CloseNow()
			t.Fatal("unauthorized socket upgraded")
		}
		if response == nil || response.StatusCode != want {
			t.Fatalf("upgrade got %v %v want %d", response, err, want)
		}
		return nil
	}
	dial(token, 503)
	upload("wrong", node.id, domain.Digest(token), 401)
	upload(authorityToken, "stale", domain.Digest(token), 409)
	upload(authorityToken, node.id, domain.Digest(token), 204)
	upload(authorityToken, node.id, domain.Digest(token), 204)
	upload(authorityToken, node.id, domain.Digest("other"), 409)
	dial(strings.Repeat("b", 64), 401)
	first := dial(token, 101)
	second := dial(token, 101)
	defer second.CloseNow()
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	_, _, err := first.Read(ctx)
	cancel()
	if err == nil {
		t.Fatal("old connection survived replacement")
	}
	first.CloseNow()
	eventually(t, func() bool {
		f.app.mu.Lock()
		defer f.app.mu.Unlock()
		return f.app.streamers["game"] != nil && f.app.streamers["game"].generation == 2
	})
	if err := f.store.Transact(context.Background(), func(s *domain.State) error {
		s.Observation.Inventory = protocol.Check{Reason: "temporary Docker outage"}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	time.Sleep(250 * time.Millisecond)
	f.app.mu.Lock()
	retainedDuringOutage := f.app.streamers["game"] != nil
	f.app.mu.Unlock()
	if !retainedDuringOutage {
		t.Fatal("inventory outage closed retained socket")
	}
	state, _ := f.store.Read(context.Background())
	f.app.Close()
	f.http.Close()
	if err := f.store.Close(); err != nil {
		t.Fatal(err)
	}
	f.store, err = sqlstore.Open(f.directory)
	if err != nil {
		t.Fatal(err)
	}
	f.app, err = New(f.store, Config{Origin: "http://127.0.0.1:8080", StateDirectory: f.directory, Development: true})
	if err != nil {
		t.Fatal(err)
	}
	f.http = httptest.NewServer(f.app.Handler())
	retained := dial(token, 101)
	defer retained.CloseNow()
	after, _ := f.store.Read(context.Background())
	if state.ServiceID != after.ServiceID || len(state.Accounts) != len(after.Accounts) {
		t.Fatal("restart changed identities")
	}
	upload(authorityToken, node.id, domain.Digest(token), 409)
	player := newBrowser(t, f.http.URL, "alice")
	if err := f.store.Transact(context.Background(), func(s *domain.State) error {
		accountID := ""
		for id, account := range s.Accounts {
			if account.Username == "alice" {
				accountID = id
			}
		}
		s.Intents["public"] = domain.Intent{ID: "public", AccountID: accountID, UserID: "save", SoftwareID: "openarena", RequestedWorkloadID: "requested", ActualWorkloadID: "game", Desired: "running", Status: "accepted"}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	player.expect(t, "POST", "/api/v1/workloads/public/stop", "stop", map[string]any{}, 202)
	dial(token, 410)
	dial(strings.Repeat("b", 64), 401)
	after, _ = f.store.Read(context.Background())
	if !after.StreamerGrants["game"].Revoked {
		t.Fatal("Stop did not persist tombstone")
	}
	ctx, cancel = context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	if _, _, err := retained.Read(ctx); err == nil {
		t.Fatal("revoked socket survived")
	}
}

func TestStreamerStartupStatusesAndTransientInventory(t *testing.T) {
	token := strings.Repeat("c", 64)
	workload := protocol.Workload{WorkloadID: "game", UserID: "player", SoftwareID: "game", SoftwareVersion: "1", State: "running"}
	base := func() domain.State {
		return domain.State{
			Authority:      &domain.StoredAuthority{Authority: domain.Authority{ID: "node", StateID: "state", Enabled: true}},
			Observation:    domain.Observation{Inventory: protocol.Check{Ready: true}, Workloads: map[string]protocol.Workload{"game": workload}},
			StreamerGrants: map[string]domain.StreamerGrant{"game": {AuthorityID: "node", StateID: "state", Workload: workload, TokenHash: domain.Digest(token)}}, Intents: map[string]domain.Intent{},
		}
	}
	tests := []struct {
		name   string
		mutate func(*domain.State)
		want   int
	}{
		{"retained", func(*domain.State) {}, 0},
		{"temporary inventory loss", func(s *domain.State) { s.Observation.Inventory = protocol.Check{Reason: "inventory unavailable"} }, 0},
		{"incomplete terminal observation", func(s *domain.State) {
			s.Observation.Inventory = protocol.Check{Reason: "incomplete"}
			w := s.Observation.Workloads["game"]
			w.State = "stopped"
			s.Observation.Workloads["game"] = w
		}, 0},
		{"unknown", func(s *domain.State) { delete(s.StreamerGrants, "game"); delete(s.Observation.Workloads, "game") }, 404},
		{"pending intent", func(s *domain.State) {
			delete(s.StreamerGrants, "game")
			delete(s.Observation.Workloads, "game")
			s.Intents["public"] = domain.Intent{RequestedWorkloadID: "game", Desired: "running", Status: "pending"}
		}, 503},
		{"pending hash", func(s *domain.State) { delete(s.StreamerGrants, "game") }, 503},
		{"terminal", func(s *domain.State) {
			w := s.Observation.Workloads["game"]
			w.State = "stopped"
			s.Observation.Workloads["game"] = w
		}, 410},
		{"revoked", func(s *domain.State) { g := s.StreamerGrants["game"]; g.Revoked = true; s.StreamerGrants["game"] = g }, 410},
		{"disabled", func(s *domain.State) { s.Authority.Enabled = false }, 403},
		{"inventory ownership conflict", func(s *domain.State) {
			s.Observation.Inventory = protocol.Check{Reason: protocol.InventoryOwnershipConflictReason}
		}, 409},
		{"ownership conflict", func(s *domain.State) {
			w := s.Observation.Workloads["game"]
			w.UserID = "other"
			s.Observation.Workloads["game"] = w
		}, 409},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			s := base()
			test.mutate(&s)
			err := authorizeStreamer(s, "game", token)
			if test.want == 0 {
				if err != nil {
					t.Fatal(err)
				}
				return
			}
			api, ok := err.(*apiError)
			if !ok || api.Status != test.want {
				t.Fatalf("got %v want %d", err, test.want)
			}
		})
	}
}
