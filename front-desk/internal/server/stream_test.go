package server

import (
	"context"
	"crypto/hmac"
	"crypto/sha1"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
)

type streamingFixture struct {
	*fixtureServer
	alice, bob *browser
	conn       *websocket.Conn
}

func streamSetup(t *testing.T, configure ...func(*Config)) *streamingFixture {
	t.Helper()
	f := setup(t, configure...)
	aliceAccount := f.account(t, "alice", "save")
	f.account(t, "bob", "other")
	token := f.enroll(t)
	startAuthority(t, f, token, filepath.Join(t.TempDir(), "ledger.json"))
	eventually(t, f.ready)
	secret := strings.Repeat("a", 64)
	err := f.store.Transact(context.Background(), func(s *domain.State) error {
		workload := protocol.Workload{WorkloadID: "game", UserID: "save", SoftwareID: "openarena", SoftwareVersion: "1", State: "running", CreatedAt: time.Now().UTC()}
		s.Observation.Workloads["game"] = workload
		s.StreamerGrants["game"] = domain.StreamerGrant{AuthorityID: s.Authority.ID, StateID: s.Authority.StateID, Workload: workload, TokenHash: domain.Digest(secret)}
		s.Intents["alias"] = domain.Intent{ID: "alias", AccountID: aliceAccount.ID, RequestedWorkloadID: "requested", ActualWorkloadID: "game", UserID: "save", SoftwareID: "openarena", Desired: "running", Status: "accepted"}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	f.app.mu.Lock()
	f.app.turn = &turnConfig{"127.0.0.1:3478", strings.Repeat("b", 64)}
	f.app.mu.Unlock()
	conn, _, err := websocket.Dial(context.Background(), strings.Replace(f.http.URL, "http:", "ws:", 1)+"/api/agents/connect/game", &websocket.DialOptions{HTTPHeader: http.Header{"Authorization": []string{"Bearer " + secret}}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.CloseNow() })
	return &streamingFixture{f, newBrowser(t, f.http.URL, "alice"), newBrowser(t, f.http.URL, "bob"), conn}
}
func rawStream(t *testing.T, b *browser, method, path, kind, body string) *http.Response {
	t.Helper()
	req, _ := http.NewRequest(method, b.url+path, strings.NewReader(body))
	req.Header.Set("Content-Type", kind)
	req.Header.Set("X-CSRF-Token", b.csrf)
	response, err := b.client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	return response
}
func checkStatus(t *testing.T, response *http.Response, want int) string {
	t.Helper()
	defer response.Body.Close()
	data, _ := io.ReadAll(response.Body)
	if response.StatusCode != want {
		t.Fatalf("got %d want %d: %s", response.StatusCode, want, data)
	}
	return string(data)
}
func readStream(t *testing.T, c *websocket.Conn) map[string]any {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_, data, err := c.Read(ctx)
	if err != nil {
		t.Fatal(err)
	}
	var request map[string]any
	if err := json.Unmarshal(data, &request); err != nil {
		t.Fatal(err)
	}
	return request
}
func writeStream(t *testing.T, c *websocket.Conn, value any) {
	t.Helper()
	data, _ := json.Marshal(value)
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	if err := c.Write(ctx, websocket.MessageText, data); err != nil {
		t.Fatal(err)
	}
}
func offerStream(t *testing.T, f *streamingFixture, id string, immediate bool) string {
	t.Helper()
	done := make(chan *http.Response, 1)
	go func() {
		done <- rawStream(t, f.alice, "POST", "/api/v1/workloads/alias/stream/offer", "application/sdp", "v=0\r\n")
	}()
	request := readStream(t, f.conn)
	if request["operation"] != "offer" || !strings.HasPrefix(request["turnUrl"].(string), "turn://") {
		t.Fatal("missing agent relay credentials")
	}
	writeStream(t, f.conn, map[string]any{"requestId": request["requestId"], "status": 201, "body": "answer", "sessionId": id})
	if immediate {
		writeStream(t, f.conn, map[string]any{"event": "sessionEnded", "sessionId": id, "reason": "captureFailed"})
	}
	response := <-done
	location := response.Header.Get("Location")
	checkStatus(t, response, 201)
	return location
}
func TestStreamHTTPIsolationReplacementEventsAndRecovery(t *testing.T) {
	f := streamSetup(t)
	checkStatus(t, rawStream(t, f.bob, "GET", "/api/v1/workloads/alias/stream/status", "", ""), 404)
	checkStatus(t, rawStream(t, f.alice, "GET", "/api/v1/workloads/alias/stream/status", "", ""), 200)
	ice := checkStatus(t, rawStream(t, f.alice, "GET", "/api/v1/workloads/game/stream/ice", "", ""), 200)
	if !strings.Contains(ice, `"iceTransportPolicy":"relay"`) || strings.Contains(ice, f.app.turn.secret) {
		t.Fatal("unsafe ICE contract")
	}
	bad := *f.alice
	bad.csrf = "wrong"
	checkStatus(t, rawStream(t, &bad, "POST", "/api/v1/workloads/game/stream/offer", "application/sdp", "offer"), 403)
	checkStatus(t, rawStream(t, f.alice, "POST", "/api/v1/workloads/game/stream/offer", "application/json", "{}"), 415)
	first := offerStream(t, f, "viewer-one", false)
	another := newBrowser(t, f.http.URL, "alice")
	checkStatus(t, rawStream(t, another, "DELETE", first, "", ""), 404)
	checkStatus(t, rawStream(t, f.bob, "GET", first, "", ""), 404)
	second := offerStream(t, f, "viewer-two", false)
	checkStatus(t, rawStream(t, f.alice, "DELETE", first, "", ""), 404)
	terminal := checkStatus(t, rawStream(t, f.alice, "GET", first, "", ""), 200)
	if !strings.Contains(terminal, `"reason":"replaced"`) {
		t.Fatal(terminal)
	}
	// A terminal event can interleave with a different reply and preserves its first reason.
	done := make(chan *http.Response, 1)
	go func() { done <- rawStream(t, f.alice, "GET", second+"/stats", "", "") }()
	request := readStream(t, f.conn)
	writeStream(t, f.conn, map[string]any{"event": "sessionEnded", "sessionId": "viewer-two", "reason": "captureFailed"})
	writeStream(t, f.conn, map[string]any{"event": "sessionEnded", "sessionId": "viewer-two", "reason": "replaced"})
	writeStream(t, f.conn, map[string]any{"requestId": request["requestId"], "status": 200, "body": "{}"})
	checkStatus(t, <-done, 200)
	terminal = checkStatus(t, rawStream(t, f.alice, "GET", second, "", ""), 200)
	if !strings.Contains(terminal, `"reason":"captureFailed"`) {
		t.Fatal(terminal)
	}
	event := checkStatus(t, rawStream(t, f.alice, "GET", second+"/events", "", ""), 200)
	if !strings.Contains(event, "sessionEnded") || !strings.Contains(event, "captureFailed") {
		t.Fatal(event)
	}
	third := offerStream(t, f, "viewer-three", true)
	eventually(t, func() bool {
		f.app.mu.Lock()
		defer f.app.mu.Unlock()
		return f.app.viewers["viewer-three"].reason == "captureFailed"
	})
	checkStatus(t, rawStream(t, f.alice, "GET", third, "", ""), 200)
	fourth := offerStream(t, f, "viewer-four", false)
	if err := f.store.Transact(context.Background(), func(s *domain.State) error { s.Observation.InventoryReceived = time.Now().Add(-time.Hour); return nil }); err != nil {
		t.Fatal(err)
	}
	checkStatus(t, rawStream(t, f.alice, "POST", "/api/v1/workloads/game/stream/offer", "application/sdp", "offer"), 503)
	time.Sleep(150 * time.Millisecond)
	f.app.mu.Lock()
	v := f.app.viewers["viewer-four"]
	preserved := v.reason == "" && f.app.streamers["game"] == v.link
	f.app.mu.Unlock()
	if !preserved {
		t.Fatal("stale management killed healthy media")
	}
	// Logout ends media through the ID-bound stop request, without a workload command.
	f.alice.expect(t, "POST", "/api/v1/auth/logout", "", map[string]any{}, 204)
	request = readStream(t, f.conn)
	if request["operation"] != "stop" || request["sessionId"] != "viewer-four" {
		t.Fatal(request)
	}
	writeStream(t, f.conn, map[string]any{"requestId": request["requestId"], "status": 204})
	checkStatus(t, rawStream(t, another, "GET", fourth, "", ""), 404)
	state, _ := f.store.Read(context.Background())
	if state.Intents["alias"].Desired != "running" {
		t.Fatal("logout stopped game")
	}
}
func TestStreamReadinessRetryAndOfferCancellation(t *testing.T) {
	f := streamSetup(t)
	done := make(chan *http.Response, 1)
	go func() {
		done <- rawStream(t, f.alice, "POST", "/api/v1/workloads/game/stream/offer", "application/sdp", "offer")
	}()
	request := readStream(t, f.conn)
	writeStream(t, f.conn, map[string]any{"requestId": request["requestId"], "status": 503, "retryAfterSeconds": 1, "body": "private diagnostics"})
	response := <-done
	if response.Header.Get("Retry-After") != "1" {
		t.Fatal("readiness retry lost")
	}
	body := checkStatus(t, response, 503)
	if strings.Contains(body, "diagnostics") {
		t.Fatal(body)
	}
	go func() {
		done <- rawStream(t, f.alice, "POST", "/api/v1/workloads/game/stream/offer", "application/sdp", "offer")
	}()
	request = readStream(t, f.conn)
	writeStream(t, f.conn, map[string]any{"requestId": request["requestId"], "status": 503, "body": "different failure"})
	response = <-done
	if response.Header.Get("Retry-After") != "" {
		t.Fatal("unrelated retry exposed")
	}
	checkStatus(t, response, 503)
	// Revoke the login while setup is blocked: receiver closes the owning generation.
	go func() {
		done <- rawStream(t, f.alice, "POST", "/api/v1/workloads/game/stream/offer", "application/sdp", "offer")
	}()
	readStream(t, f.conn)
	f.alice.expect(t, "POST", "/api/v1/auth/logout", "", map[string]any{}, 204)
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	if _, _, err := f.conn.Read(ctx); err == nil {
		t.Fatal("revoked pending offer connection survived")
	}
	response = <-done
	if response.StatusCode < 400 {
		t.Fatal("revoked offer succeeded")
	}
	response.Body.Close()
}
func TestTURNPrivateConfigurationAndDistinctCredentials(t *testing.T) {
	if config, err := loadTURN(Config{}); err != nil || config != nil {
		t.Fatal(err)
	}
	secretFile := filepath.Join(t.TempDir(), "secret")
	if err := os.WriteFile(secretFile, []byte(strings.Repeat("a", 64)), 0600); err != nil {
		t.Fatal(err)
	}
	for _, address := range []string{"", "example.org:3478", "[::1]:3478", "127.0.0.1:0", "turn:127.0.0.1:3478"} {
		if _, err := loadTURN(Config{TURNAddress: address, TURNSecretFile: secretFile}); err == nil {
			t.Fatal(address)
		}
	}
	turn, err := loadTURN(Config{TURNAddress: "127.0.0.1:3478", TURNSecretFile: secretFile})
	if err != nil {
		t.Fatal(err)
	}
	first, _ := turn.credentials()
	second, _ := turn.credentials()
	if first.Username == second.Username {
		t.Fatal("reused credential")
	}
	mac := hmac.New(sha1.New, []byte(strings.Repeat("a", 64)))
	mac.Write([]byte(first.Username))
	if first.Credential != base64.StdEncoding.EncodeToString(mac.Sum(nil)) {
		t.Fatal("coturn HMAC mismatch")
	}
	if err := os.Chmod(secretFile, 0644); err != nil {
		t.Fatal(err)
	}
	if _, err := loadTURN(Config{TURNAddress: "127.0.0.1:3478", TURNSecretFile: secretFile}); err == nil {
		t.Fatal("public secret accepted")
	}
}

func TestStreamCancelledReadPreservesMediaAndReconnectFencesPending(t *testing.T) {
	f := streamSetup(t)
	location := offerStream(t, f, "viewer", false)
	ctx, cancel := context.WithCancel(context.Background())
	req, _ := http.NewRequestWithContext(ctx, "GET", f.http.URL+location+"/stats", nil)
	done := make(chan error, 1)
	go func() {
		response, err := f.alice.client.Do(req)
		if response != nil {
			response.Body.Close()
		}
		done <- err
	}()
	request := readStream(t, f.conn)
	cancel()
	<-done
	eventually(t, func() bool {
		f.app.mu.Lock()
		defer f.app.mu.Unlock()
		return len(f.app.streamers["game"].pending) == 0
	})
	writeStream(t, f.conn, map[string]any{"requestId": request["requestId"], "status": 200, "body": "{}"})
	f.app.mu.Lock()
	preserved := f.app.viewers["viewer"].reason == ""
	f.app.mu.Unlock()
	if !preserved {
		t.Fatal("stats cancellation ended media")
	}
	// A same-origin SSE observer can disappear independently of media.
	eventCtx, eventCancel := context.WithCancel(context.Background())
	eventReq, _ := http.NewRequestWithContext(eventCtx, "GET", f.http.URL+location+"/events", nil)
	response, err := f.alice.client.Do(eventReq)
	if err != nil {
		t.Fatal(err)
	}
	eventCancel()
	response.Body.Close()
	pending := make(chan *http.Response, 1)
	go func() { pending <- rawStream(t, f.alice, "GET", location+"/stats", "", "") }()
	readStream(t, f.conn)
	replacement, _, err := websocket.Dial(context.Background(), strings.Replace(f.http.URL, "http:", "ws:", 1)+"/api/agents/connect/game", &websocket.DialOptions{HTTPHeader: http.Header{"Authorization": []string{"Bearer " + strings.Repeat("a", 64)}}})
	if err != nil {
		t.Fatal(err)
	}
	defer replacement.CloseNow()
	checkStatus(t, <-pending, 503)
	terminal := checkStatus(t, rawStream(t, f.alice, "GET", location, "", ""), 200)
	if !strings.Contains(terminal, "connectionLost") {
		t.Fatal(terminal)
	}
	f.conn = replacement
	next := offerStream(t, f, "fresh-viewer", false)
	checkStatus(t, rawStream(t, f.alice, "DELETE", location, "", ""), 404)
	// The old closure cannot remove replacement ownership.
	f.app.mu.Lock()
	current := f.app.viewers["fresh-viewer"]
	alive := current.reason == "" && f.app.streamers["game"] == current.link
	f.app.mu.Unlock()
	if !alive || next == "" {
		t.Fatal("old link mutated replacement")
	}
}

func TestStreamRevocationAndOfflineStop(t *testing.T) {
	for _, change := range []string{"expiry", "password", "role", "disabled", "stop"} {
		t.Run(change, func(t *testing.T) {
			f := streamSetup(t)
			offerStream(t, f, "viewer", false)
			if change == "stop" {
				f.app.mu.Lock()
				f.app.link.conn.CloseNow()
				f.app.mu.Unlock()
				eventually(t, func() bool { return !f.ready() })
				f.alice.expect(t, "POST", "/api/v1/workloads/alias/stop", "stop-key", map[string]any{}, 202)
			} else if change == "expiry" {
				if err := f.store.Transact(context.Background(), func(s *domain.State) error {
					for hash, session := range s.Sessions {
						if s.Accounts[session.AccountID].Username == "alice" {
							session.Expires = time.Now().Add(-time.Second)
							s.Sessions[hash] = session
						}
					}
					return nil
				}); err != nil {
					t.Fatal(err)
				}
			} else {
				state, _ := f.store.Read(context.Background())
				var id string
				for key, account := range state.Accounts {
					if account.Username == "alice" {
						id = key
					}
				}
				switch change {
				case "password":
					f.admin.expect(t, "POST", "/api/v1/admin/accounts/"+id+"/password", "", map[string]string{"password": "new-password-value"}, 204)
				case "role":
					f.admin.expect(t, "PATCH", "/api/v1/admin/accounts/"+id, "", map[string]string{"role": "admin"}, 200)
				case "disabled":
					f.admin.expect(t, "PATCH", "/api/v1/admin/accounts/"+id, "", map[string]bool{"enabled": false}, 200)
				}
			}
			eventually(t, func() bool { f.app.mu.Lock(); defer f.app.mu.Unlock(); return f.app.viewers["viewer"].reason != "" })
			if change != "stop" {
				request := readStream(t, f.conn)
				if request["operation"] != "stop" || request["sessionId"] != "viewer" {
					t.Fatal(request)
				}
				writeStream(t, f.conn, map[string]any{"requestId": request["requestId"], "status": 204})
			}
			state, _ := f.store.Read(context.Background())
			if change != "stop" && state.Intents["alias"].Desired != "running" {
				t.Fatal("auth revocation changed workload")
			}
		})
	}
}

func TestStreamOriginAndTerminalRetention(t *testing.T) {
	f := streamSetup(t)
	location := offerStream(t, f, "ended", true)
	req, _ := http.NewRequest("POST", f.http.URL+"/api/v1/workloads/game/stream/offer", strings.NewReader("offer"))
	req.Header.Set("Content-Type", "application/sdp")
	req.Header.Set("X-CSRF-Token", f.alice.csrf)
	req.Header.Set("Origin", "https://attacker.example")
	response, err := f.alice.client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	checkStatus(t, response, 403)
	eventually(t, func() bool { f.app.mu.Lock(); defer f.app.mu.Unlock(); return f.app.viewers["ended"].reason != "" })
	f.app.mu.Lock()
	f.app.viewers["ended"].ended = time.Now().Add(-61 * time.Second)
	f.app.mu.Unlock()
	checkStatus(t, rawStream(t, f.alice, "GET", location, "", ""), 404)
}

func TestStreamCancelledOfferClosesOnlyItsGeneration(t *testing.T) {
	f := streamSetup(t)
	ctx, cancel := context.WithCancel(context.Background())
	request, _ := http.NewRequestWithContext(ctx, "POST", f.http.URL+"/api/v1/workloads/game/stream/offer", strings.NewReader("offer"))
	request.Header.Set("Content-Type", "application/sdp")
	request.Header.Set("X-CSRF-Token", f.alice.csrf)
	done := make(chan error, 1)
	go func() {
		response, err := f.alice.client.Do(request)
		if response != nil {
			response.Body.Close()
		}
		done <- err
	}()
	readStream(t, f.conn)
	cancel()
	<-done
	closeCtx, stop := context.WithTimeout(context.Background(), time.Second)
	defer stop()
	if _, _, err := f.conn.Read(closeCtx); err == nil {
		t.Fatal("cancelled offer left generation open")
	}
	eventually(t, func() bool { f.app.mu.Lock(); defer f.app.mu.Unlock(); return f.app.streamers["game"] == nil })
	state, _ := f.store.Read(context.Background())
	if state.Intents["alias"].Desired != "running" {
		t.Fatal("offer cancellation stopped workload")
	}
}

func TestStreamSurvivesProductionWriteDeadline(t *testing.T) {
	f := streamSetup(t)
	server := httptest.NewUnstartedServer(f.app.Handler())
	server.Config.WriteTimeout = 15 * time.Second
	server.Start()
	defer server.Close()
	f.alice.url = server.URL
	f.alice.client.Timeout = 50 * time.Second
	type offerResult struct {
		response *http.Response
		err      error
	}
	done := make(chan offerResult, 1)
	go func() {
		request, err := http.NewRequest("POST", server.URL+"/api/v1/workloads/alias/stream/offer", strings.NewReader("v=0\r\n"))
		if err != nil {
			done <- offerResult{err: err}
			return
		}
		request.Header.Set("Content-Type", "application/sdp")
		request.Header.Set("X-CSRF-Token", f.alice.csrf)
		response, err := f.alice.client.Do(request)
		done <- offerResult{response, err}
	}()
	request := readStream(t, f.conn)
	time.Sleep(16 * time.Second)
	// The controlled authority does not publish periodic inventory; retain fresh health
	// so this check isolates HTTP deadlines rather than readiness expiry.
	if err := f.store.Transact(context.Background(), func(s *domain.State) error {
		s.Observation.InventoryReceived = time.Now().UTC()
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	writeStream(t, f.conn, map[string]any{"requestId": request["requestId"], "status": 201, "body": "answer", "sessionId": "delayed-viewer"})
	result := <-done
	if result.err != nil {
		t.Fatal(result.err)
	}
	response := result.response
	location := response.Header.Get("Location")
	if body := checkStatus(t, response, 201); body != "answer" {
		t.Fatal("lost delayed answer", body)
	}
	events := rawStream(t, f.alice, "GET", location+"/events", "", "")
	defer events.Body.Close()
	time.AfterFunc(16*time.Second, func() {
		f.app.mu.Lock()
		f.app.viewers["delayed-viewer"].end("captureFailed")
		f.app.mu.Unlock()
	})
	body, err := io.ReadAll(events.Body)
	if err != nil || !strings.Contains(string(body), ": keepalive") || !strings.Contains(string(body), "captureFailed") {
		t.Fatalf("lost late SSE delivery: %s (%v)", body, err)
	}
}

func TestStreamerReadFailuresPreserveMediaAndEnforceRecoveredRevocation(t *testing.T) {
	f := streamSetup(t)
	offerStream(t, f, "healthy-viewer", false)
	f.failure.readFailures.Store(4)
	eventually(t, func() bool { return f.failure.readFailures.Load() == 0 })
	f.app.mu.Lock()
	alive := f.app.streamers["game"] != nil && f.app.viewers["healthy-viewer"].reason == ""
	f.app.mu.Unlock()
	if !alive {
		t.Fatal("transient read failure revoked healthy media")
	}
	// Real signaling still traverses the same socket after storage recovers.
	offerStream(t, f, "replacement-viewer", false)
	f.failure.readFailures.Store(1000)
	if err := f.store.Transact(context.Background(), func(s *domain.State) error {
		grant := s.StreamerGrants["game"]
		grant.Revoked = true
		s.StreamerGrants["game"] = grant
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	f.failure.readFailures.Store(0)
	eventually(t, func() bool {
		f.app.mu.Lock()
		defer f.app.mu.Unlock()
		return f.app.streamers["game"] == nil && f.app.viewers["replacement-viewer"].reason != ""
	})
}

func TestStreamerPersistentReadFailureClosesWithinGrace(t *testing.T) {
	f := streamSetup(t)
	f.failure.readFailures.Store(1000)
	deadline := time.Now().Add(7 * time.Second)
	for time.Now().Before(deadline) {
		f.app.mu.Lock()
		closed := f.app.streamers["game"] == nil
		f.app.mu.Unlock()
		if closed {
			f.failure.readFailures.Store(0)
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatal("persistent storage outage left authorization unchecked")
}

func TestCatalogOutagePreservesPlaybackButBlocksLaunch(t *testing.T) {
	f := streamSetup(t)
	for _, available := range []bool{false, true} {
		if err := f.store.Transact(context.Background(), func(s *domain.State) error {
			old := time.Now().Add(-time.Hour)
			s.Observation.CatalogStatus.Available = available
			s.Observation.CatalogStatus.ObservedAt = &old
			s.Observation.InventoryReceived = time.Now()
			return nil
		}); err != nil {
			t.Fatal(err)
		}
		checkStatus(t, rawStream(t, f.alice, "GET", "/api/v1/workloads/alias/stream/status", "", ""), 200)
		status := checkStatus(t, rawStream(t, f.alice, "GET", "/api/v1/workloads/alias/stream/status", "", ""), 200)
		if !strings.Contains(status, `"ready":true`) {
			t.Fatal("catalog outage blocked playback", status)
		}
		if works := f.alice.expect(t, "GET", "/api/v1/workloads", "", nil, 200); strings.Contains(string(works), `"stale":true`) {
			t.Fatal("catalog outage marked media stale", string(works))
		}
		f.alice.expect(t, "POST", "/api/v1/play", "catalog-outage", launchBody(t, f.alice), 409)
	}
	offerStream(t, f, "catalog-outage-viewer", false)
	if err := f.store.Transact(context.Background(), func(s *domain.State) error { s.Observation.InventoryReceived = time.Now().Add(-time.Hour); return nil }); err != nil {
		t.Fatal(err)
	}
	status := checkStatus(t, rawStream(t, f.alice, "GET", "/api/v1/workloads/alias/stream/status", "", ""), 200)
	if !strings.Contains(status, `"ready":false`) {
		t.Fatal("stale inventory permits attachment", status)
	}
}
