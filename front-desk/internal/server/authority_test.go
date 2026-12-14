package server

import (
	"context"
	"encoding/json"
	"net/http"
	"path/filepath"
	"testing"
	"time"

	"github.com/coder/websocket"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
)

func TestOnlyOneAuthorityCanBeEnrolled(t *testing.T) {
	f := setup(t)
	token := f.enroll(t)
	for _, kind := range []string{"standalone", "plexus"} {
		f.admin.expect(t, "POST", "/api/v1/admin/authority", "", map[string]string{"authorityId": "second", "stateId": "second-state", "kind": kind}, 409)
	}
	state, _ := f.store.Read(context.Background())
	if state.Authority.ID != "node" {
		t.Fatal("second enrollment replaced authority")
	}
	startAuthority(t, f, token, filepath.Join(t.TempDir(), "ledger.json"))
	eventually(t, f.ready)
	for _, path := range []string{"/api/v1/admin/nodes", "/api/v1/admin/bindings", "/api/v1/admin/nodes/node/catalog"} {
		f.admin.expect(t, "GET", path, "", nil, 404)
	}
	f.admin.expect(t, "POST", "/api/v1/admin/nodes", "", map[string]any{}, 404)
	f.admin.expect(t, "POST", "/api/v1/admin/bindings", "", map[string]any{}, 404)
	request, _ := http.NewRequest("GET", f.http.URL+"/api/v1/nodes/connect", nil)
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.StatusCode != 404 {
		t.Fatal("legacy node-management endpoint retained")
	}
}
func TestPlexusOwnsDeploymentIdentityAndCatalog(t *testing.T) {
	f := setup(t)
	account := f.account(t, "alice", "existing-save")
	token := f.enroll(t, "plexus")
	path := filepath.Join(t.TempDir(), "ledger.json")
	peer := startAuthority(t, f, token, path, "plexus")
	eventually(t, f.ready)
	player := newBrowser(t, f.http.URL, "alice")
	intent := createLaunch(t, f, player, "first")
	eventually(t, func() bool { return intentStatus(f, intent.ID, "accepted") })
	state, _ := f.store.Read(context.Background())
	if state.Accounts[account.ID].PlayerID != "existing-save" || state.Intents[intent.ID].UserID != "existing-save" {
		t.Fatal("plexus launch did not use the account's stable deployment identity")
	}
	// A worker node cannot impersonate the enrolled plexus, even with its token.
	worker, _, err := dialAuthority(t, f, token, true)
	if err != nil {
		t.Fatal(err)
	}
	defer worker.CloseNow()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	data, _ := protocol.Encode(&protocol.Hello{Type: "hello", AuthorityID: "node", StateID: "state", BootID: "worker", AgentVersion: "test", Kind: "standalone"})
	if err := worker.Write(ctx, websocket.MessageText, data); err != nil {
		t.Fatal(err)
	}
	if _, _, err := worker.Read(ctx); err == nil {
		t.Fatal("worker bypassed the plexus")
	}
	if !f.ready() {
		t.Fatal("wrong authority kind displaced plexus")
	}
	peer.conn.CloseNow()
	eventually(t, func() bool { return !f.ready() })
	startAuthority(t, f, token, path, "plexus")
	eventually(t, f.ready)
	state, _ = f.store.Read(context.Background())
	if state.Accounts[account.ID].PlayerID != "existing-save" || len(state.Intents) != 1 {
		t.Fatal("plexus reconnect changed player identity or relaunched game")
	}
	data = player.expect(t, "GET", "/api/v1/workloads", "", nil, 200)
	assertPlayerProjection(t, data)
	adminData := f.admin.expect(t, "GET", "/api/v1/admin/authority", "", nil, 200)
	var view authorityView
	if err := json.Unmarshal(adminData, &view); err != nil {
		t.Fatal(err)
	}
	if view.Authority.Kind != "plexus" {
		t.Fatal("authority kind not preserved")
	}
}
