package server

import (
	"context"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
	"path/filepath"
	"strings"
	"testing"
)

func TestLocalViewerIsOptInOwnedAndCurrent(t *testing.T) {
	f := setup(t)
	f.account(t, "alice", "save-alice")
	f.account(t, "bobby", "save-bobby")
	token := f.enroll(t)
	startAuthority(t, f, token, filepath.Join(t.TempDir(), "ledger.json"))
	eventually(t, f.ready)
	alice := newBrowser(t, f.http.URL, "alice")
	bob := newBrowser(t, f.http.URL, "bobby")
	alice.expect(t, "POST", "/api/v1/play", "local-launch", launchBody(t, alice), 202)
	eventually(t, func() bool {
		state, _ := f.store.Read(context.Background())
		for _, w := range state.Observation.Workloads {
			if w.State == "running" {
				return true
			}
		}
		return false
	})
	if err := f.store.Transact(context.Background(), func(s *domain.State) error {
		for id, w := range s.Observation.Workloads {
			w.LocalAgentURL = "http://127.0.0.1:45678"
			s.Observation.Workloads[id] = w
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if data := alice.expect(t, "GET", "/api/v1/workloads", "", nil, 200); strings.Contains(string(data), "localViewerUrl") {
		t.Fatal("local URL exposed without opt-in")
	}
	f.app.config.LocalViewerOrigin = "http://127.0.0.1:5198"
	data := alice.expect(t, "GET", "/api/v1/workloads", "", nil, 200)
	if !strings.Contains(string(data), "http://127.0.0.1:5198/?localAgent=127.0.0.1%3A45678") {
		t.Fatal("missing local viewer link", string(data))
	}
	if data := bob.expect(t, "GET", "/api/v1/workloads", "", nil, 200); strings.Contains(string(data), "localViewerUrl") {
		t.Fatal("other user received viewer link")
	}
	f.app.mu.Lock()
	link := f.app.link
	f.app.link = nil
	f.app.mu.Unlock()
	if data := alice.expect(t, "GET", "/api/v1/workloads", "", nil, 200); strings.Contains(string(data), "localViewerUrl") {
		t.Fatal("offline observation retained actionable link")
	}
	f.app.mu.Lock()
	f.app.link = link
	f.app.mu.Unlock()
	for _, state := range []string{"starting", "stopping", "stopped", "failed"} {
		if f.app.localViewerURL(protocol.Workload{State: state, LocalAgentURL: "http://127.0.0.1:45678"}, false, "running") != "" {
			t.Fatal("inactive workload link")
		}
	}
	if f.app.localViewerURL(protocol.Workload{State: "running", LocalAgentURL: "http://127.0.0.1:45678"}, false, "stopped") != "" {
		t.Fatal("stop-requested workload retained link")
	}
}
func TestLocalViewerConfigurationRequiresLoopbackDevelopment(t *testing.T) {
	for _, test := range []struct {
		viewer string
		dev    bool
		valid  bool
	}{{"http://127.0.0.1:5198", true, true}, {"http://127.0.0.1:5198", false, false}, {"http://192.168.0.2:5198", true, false}, {"http://secret@127.0.0.1:5198", true, false}, {"http://127.0.0.1:5198/path", true, false}} {
		c := Config{Origin: "http://127.0.0.1:8080", StateDirectory: t.TempDir(), Development: test.dev, LocalViewerOrigin: test.viewer}
		if (c.Validate() == nil) != test.valid {
			t.Fatal(test)
		}
	}
}
