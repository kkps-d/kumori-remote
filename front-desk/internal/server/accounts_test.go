package server

import (
	"bytes"
	"context"
	"encoding/json"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
	"net/http"
	"testing"
	"time"
)

func TestAccountSessionsRolesCSRFAndRevocation(t *testing.T) {
	f := setup(t)
	alice := f.account(t, "alice")
	player := newBrowser(t, f.http.URL, "alice")
	player.expect(t, "GET", "/api/v1/admin/accounts", "", nil, 403)
	originalCSRF := f.admin.csrf
	f.admin.csrf = "incorrect"
	f.admin.expect(t, "POST", "/api/v1/admin/accounts", "", map[string]string{"username": "bad", "password": testPassword, "role": "user"}, 403)
	f.admin.csrf = originalCSRF
	data := f.admin.expect(t, "GET", "/api/v1/admin/accounts", "", nil, 200)
	if bytes.Contains(data, []byte("Hash")) || bytes.Contains(data, []byte(testPassword)) {
		t.Fatal("account response leaked credentials")
	}
	var accounts []domain.Account
	_ = json.Unmarshal(data, &accounts)
	adminID := ""
	for _, account := range accounts {
		if account.Role == "admin" {
			adminID = account.ID
		}
	}
	f.admin.expect(t, "PATCH", "/api/v1/admin/accounts/"+adminID, "", map[string]bool{"enabled": false}, 409)
	f.admin.expect(t, "POST", "/api/v1/admin/accounts/"+alice.ID+"/password", "", map[string]string{"password": testPassword}, 204)
	player.expect(t, "GET", "/api/v1/auth/session", "", nil, 401)
	player = newBrowser(t, f.http.URL, "alice")
	f.admin.expect(t, "PATCH", "/api/v1/admin/accounts/"+alice.ID, "", map[string]bool{"enabled": false}, 200)
	player.expect(t, "GET", "/api/v1/auth/session", "", nil, 401)
	f.admin.expect(t, "PATCH", "/api/v1/admin/accounts/"+alice.ID, "", map[string]bool{"enabled": true}, 200)
	player = newBrowser(t, f.http.URL, "alice")
	player.expect(t, "POST", "/api/v1/auth/logout", "", map[string]any{}, 204)
	player.expect(t, "GET", "/api/v1/auth/session", "", nil, 401)
	player = newBrowser(t, f.http.URL, "alice")
	if err := f.store.Transact(context.Background(), func(s *domain.State) error {
		for id, session := range s.Sessions {
			if session.AccountID == alice.ID {
				session.Expires = time.Now().Add(-time.Second)
				s.Sessions[id] = session
			}
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	player.expect(t, "GET", "/api/v1/auth/session", "", nil, 401)
	if err := Bootstrap(context.Background(), f.store, "second", testPassword); err == nil {
		t.Fatal("bootstrap allowed on populated store")
	}
}
func TestLoginOriginAndRateLimit(t *testing.T) {
	f := setup(t)
	request, _ := http.NewRequest("POST", f.http.URL+"/api/v1/auth/login", bytes.NewBufferString(`{"username":"operator","password":"`+testPassword+`"}`))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Origin", "https://other.example")
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.StatusCode != 403 {
		t.Fatal("foreign login origin accepted")
	}
	f.app.mu.Lock()
	f.app.attempts["user:operator"] = loginBucket{Failures: 15, Until: time.Now().Add(time.Minute)}
	f.app.mu.Unlock()
	f.admin.expect(t, "POST", "/api/v1/auth/login", "", map[string]string{"username": "operator", "password": testPassword}, 429)
}
func TestPlayerIdentityIsAccountScopedAndUnique(t *testing.T) {
	f := setup(t)
	alice := f.account(t, "alice", "existing-save")
	f.admin.expect(t, "POST", "/api/v1/admin/accounts", "", map[string]string{"username": "bob", "password": testPassword, "role": "user", "playerId": "existing-save"}, 409)
	player := newBrowser(t, f.http.URL, "alice")
	player.expect(t, "POST", "/api/v1/admin/accounts", "", map[string]string{"username": "other", "password": testPassword, "role": "user", "playerId": "existing-save"}, 403)
	state, _ := f.store.Read(context.Background())
	if state.Accounts[alice.ID].PlayerID != "existing-save" {
		t.Fatal("account lost its player identity")
	}
}

func TestEnrollmentReturnsCredentialWithoutPostCommitRead(t *testing.T) {
	f := setup(t)
	before, err := f.store.Read(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	f.failure.failReadAfterWrite.Store(true)
	data := f.admin.expect(t, "POST", "/api/v1/admin/authority", "", map[string]string{"authorityId": "node", "stateId": "state", "kind": "standalone"}, 201)
	var response struct {
		Token       string `json:"token"`
		FrontDeskID string `json:"frontDeskId"`
	}
	if err := json.Unmarshal(data, &response); err != nil {
		t.Fatal(err)
	}
	if len(response.Token) != 64 || response.FrontDeskID != before.ServiceID || f.failure.readFailures.Load() != 1 {
		t.Fatal("enrollment used a post-commit read", string(data))
	}
	f.failure.readFailures.Store(0)
}
