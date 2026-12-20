package server

import (
	"bufio"
	"context"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
)

type handshakeGateWriter struct {
	http.ResponseWriter
	entered, release chan struct{}
}

func (w handshakeGateWriter) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	close(w.entered)
	<-w.release
	return http.NewResponseController(w.ResponseWriter).Hijack()
}
func TestStalledStreamerHandshakeReleasesAppLockAndRechecksRevocation(t *testing.T) {
	f := setup(t)
	f.enroll(t)
	token := strings.Repeat("a", 64)
	if err := f.store.Transact(context.Background(), func(s *domain.State) error {
		workload := protocol.Workload{WorkloadID: "game", UserID: "alice", SoftwareID: "openarena", SoftwareVersion: "1", State: "running"}
		s.Observation.Inventory = protocol.Check{Ready: true}
		s.Observation.Workloads = map[string]protocol.Workload{"game": workload}
		s.StreamerGrants = map[string]domain.StreamerGrant{"game": {AuthorityID: s.Authority.ID, StateID: s.Authority.StateID, Workload: workload, TokenHash: domain.Digest(token)}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	entered, release := make(chan struct{}), make(chan struct{})
	handler := f.app.Handler()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		handler.ServeHTTP(handshakeGateWriter{w, entered, release}, r)
	}))
	defer server.Close()
	released := false
	defer func() {
		if !released {
			close(release)
		}
	}()
	done := make(chan error, 1)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		conn, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(server.URL, "http")+"/api/agents/connect/game", &websocket.DialOptions{HTTPHeader: http.Header{"Authorization": []string{"Bearer " + token}}})
		if conn != nil {
			defer conn.CloseNow()
			_, _, err = conn.Read(ctx)
		}
		done <- err
	}()
	select {
	case <-entered:
	case <-time.After(3 * time.Second):
		t.Fatal("handshake did not start")
	}
	if !f.app.mu.TryLock() {
		t.Fatal("stalled handshake holds App.mu")
	}
	f.app.mu.Unlock()
	if err := f.store.Transact(context.Background(), func(s *domain.State) error {
		grant := s.StreamerGrants["game"]
		grant.Revoked = true
		s.StreamerGrants["game"] = grant
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	close(release)
	released = true
	select {
	case err := <-done:
		if err == nil || errors.Is(err, context.DeadlineExceeded) {
			t.Fatal("revoked handshake remained usable", err)
		}
	case <-time.After(4 * time.Second):
		t.Fatal("revoked handshake did not terminate")
	}
	f.app.mu.Lock()
	installed := f.app.streamers["game"] != nil
	f.app.mu.Unlock()
	if installed {
		t.Fatal("revoked streamer installed after stalled handshake")
	}
}
