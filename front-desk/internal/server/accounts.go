package server

import (
	"context"
	"fmt"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
	"net"
	"net/http"
	"net/netip"
	"sort"
	"strings"
	"time"
)

func Bootstrap(ctx context.Context, repo domain.Repository, username, password string) error {
	name, err := domain.Username(username)
	if err != nil {
		return err
	}
	hash, err := domain.HashPassword(password)
	if err != nil {
		return err
	}
	id, err := protocol.NewID()
	if err != nil {
		return err
	}
	return repo.Transact(ctx, func(s *domain.State) error {
		if len(s.Accounts) != 0 {
			return fail(409, "bootstrap requires an empty account store")
		}
		s.Accounts[id] = domain.StoredAccount{Account: domain.Account{ID: id, Username: name, Role: "admin", Enabled: true}, PasswordHash: hash, PlayerID: id}
		return nil
	})
}
func (a *App) login(w http.ResponseWriter, r *http.Request) {
	if r.Header.Get("Origin") != "" && r.Header.Get("Origin") != a.config.Origin {
		failure(w, fail(403, "origin rejected"))
		return
	}
	var body struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := decode(w, r, &body); err != nil {
		failure(w, err)
		return
	}
	name, err := domain.Username(body.Username)
	if err != nil || domain.PasswordLength(body.Password) > 128 || body.Password == "" {
		failure(w, fail(401, "invalid username or password"))
		return
	}
	ip, err := a.loginClientIP(r)
	if err != nil {
		failure(w, fail(400, "invalid forwarded client address"))
		return
	}
	select {
	case a.hashing <- struct{}{}:
		defer func() { <-a.hashing }()
	default:
		failure(w, fail(429, "sign-in service is busy"))
		return
	}
	now := time.Now()
	a.mu.Lock()
	for key, bucket := range a.attempts {
		if bucket.Pending == 0 && !now.Before(bucket.Until) {
			delete(a.attempts, key)
		}
	}
	keys := []string{"ip:" + ip, "user:" + name}
	for _, key := range keys {
		bucket := a.attempts[key]
		if bucket.Failures+bucket.Pending >= 15 || len(a.attempts) >= 10000 {
			a.mu.Unlock()
			failure(w, fail(429, "too many sign-in attempts"))
			return
		}
	}
	// Reserve concurrent attempts without charging service/storage failures.
	for _, key := range keys {
		bucket := a.attempts[key]
		if bucket.Until.IsZero() {
			bucket.Until = now.Add(15 * time.Minute)
		}
		bucket.Pending++
		a.attempts[key] = bucket
	}
	a.mu.Unlock()
	credentialFailure := false
	authenticated := false
	defer func() {
		a.mu.Lock()
		defer a.mu.Unlock()
		for _, key := range keys {
			bucket := a.attempts[key]
			bucket.Pending--
			if credentialFailure {
				bucket.Failures++
			}
			// A valid account must not reset other clients' IP failures.
			if authenticated && key == "user:"+name {
				bucket.Failures = 0
			}
			if bucket.Pending == 0 && bucket.Failures == 0 {
				delete(a.attempts, key)
			} else {
				a.attempts[key] = bucket
			}
		}
	}()
	state, err := a.repo.Read(r.Context())
	if err != nil {
		failure(w, err)
		return
	}
	found := domain.StoredAccount{}
	hash := a.dummyHash
	for _, account := range state.Accounts {
		if account.Username == name {
			found = account
			hash = account.PasswordHash
			break
		}
	}
	valid := domain.VerifyPassword(hash, body.Password)
	if !valid || found.ID == "" || !found.Enabled {
		credentialFailure = true
		failure(w, fail(401, "invalid username or password"))
		return
	}
	secret, err := domain.Secret()
	if err != nil {
		failure(w, err)
		return
	}
	csrf, err := domain.Secret()
	if err != nil {
		failure(w, err)
		return
	}
	session := domain.Session{AccountID: found.ID, CSRF: csrf, Expires: time.Now().UTC().Add(8 * time.Hour)}
	err = a.repo.Transact(r.Context(), func(s *domain.State) error {
		current := s.Accounts[found.ID]
		if !current.Enabled || current.PasswordHash != hash {
			return fail(401, "invalid username or password")
		}
		for id, old := range s.Sessions {
			if !time.Now().Before(old.Expires) {
				delete(s.Sessions, id)
			}
		}
		s.Sessions[domain.Digest(secret)] = session
		found = current
		return nil
	})
	if err != nil {
		failure(w, err)
		return
	}
	authenticated = true
	http.SetCookie(w, &http.Cookie{Name: "kumori_session", Value: secret, Path: "/", HttpOnly: true, Secure: strings.HasPrefix(a.config.Origin, "https://"), SameSite: http.SameSiteLaxMode, Expires: session.Expires, MaxAge: 8 * 60 * 60})
	respond(w, 200, map[string]any{"account": found.Account, "csrfToken": csrf})
}
func (a *App) session(w http.ResponseWriter, r *http.Request) {
	state, err := a.repo.Read(r.Context())
	if err != nil {
		failure(w, err)
		return
	}
	p := actor(r)
	respond(w, 200, map[string]any{"account": p.Account, "csrfToken": state.Sessions[p.SessionHash].CSRF})
}
func (a *App) logout(w http.ResponseWriter, r *http.Request) {
	err := a.mutate(r, false, func(s *domain.State) error { delete(s.Sessions, actor(r).SessionHash); return nil })
	if err != nil {
		failure(w, err)
		return
	}
	http.SetCookie(w, &http.Cookie{Name: "kumori_session", Path: "/", HttpOnly: true, Secure: strings.HasPrefix(a.config.Origin, "https://"), SameSite: http.SameSiteLaxMode, MaxAge: -1})
	respond(w, 204, nil)
}
func (a *App) accounts(w http.ResponseWriter, r *http.Request) {
	state, err := a.repo.Read(r.Context())
	if err != nil {
		failure(w, err)
		return
	}
	values := []adminAccount{}
	for _, account := range state.Accounts {
		values = append(values, adminAccount{Account: account.Account, PlayerID: account.PlayerID})
	}
	sort.Slice(values, func(i, j int) bool { return values[i].Username < values[j].Username })
	respond(w, 200, values)
}
func (a *App) createAccount(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Username string `json:"username"`
		Password string `json:"password"`
		Role     string `json:"role"`
		PlayerID string `json:"playerId,omitempty"`
	}
	if err := decode(w, r, &body); err != nil {
		failure(w, err)
		return
	}
	name, err := domain.Username(body.Username)
	if err != nil {
		failure(w, fail(400, err.Error()))
		return
	}
	if body.Role != "user" && body.Role != "admin" {
		failure(w, fail(400, "role must be user or admin"))
		return
	}
	hash, err := domain.HashPassword(body.Password)
	if err != nil {
		failure(w, fail(400, err.Error()))
		return
	}
	id, err := protocol.NewID()
	if err != nil {
		failure(w, err)
		return
	}
	if body.PlayerID == "" {
		body.PlayerID = id
	}
	if !protocol.ValidID(body.PlayerID) {
		failure(w, fail(400, "invalid player identity"))
		return
	}
	account := domain.Account{ID: id, Username: name, Role: body.Role, Enabled: true}
	err = a.mutate(r, true, func(s *domain.State) error {
		for _, old := range s.Accounts {
			if old.PlayerID == body.PlayerID {
				return fail(409, "player identity already belongs to another account")
			}
			if old.Username == name {
				return fail(409, "username already exists")
			}
		}
		s.Accounts[id] = domain.StoredAccount{Account: account, PasswordHash: hash, PlayerID: body.PlayerID}
		return nil
	})
	if err != nil {
		failure(w, err)
		return
	}
	respond(w, 201, adminAccount{Account: account, PlayerID: body.PlayerID})
}
func revokeSessions(s *domain.State, accountID string) {
	for id, session := range s.Sessions {
		if session.AccountID == accountID {
			delete(s.Sessions, id)
		}
	}
}
func (a *App) updateAccount(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Enabled *bool   `json:"enabled"`
		Role    *string `json:"role"`
	}
	if err := decode(w, r, &body); err != nil {
		failure(w, err)
		return
	}
	if body.Enabled == nil && body.Role == nil {
		failure(w, fail(400, "provide enabled or role"))
		return
	}
	var result domain.Account
	err := a.mutate(r, true, func(s *domain.State) error {
		account, ok := s.Accounts[r.PathValue("id")]
		if !ok {
			return fail(404, "account not found")
		}
		if body.Enabled != nil {
			account.Enabled = *body.Enabled
		}
		if body.Role != nil {
			if *body.Role != "user" && *body.Role != "admin" {
				return fail(400, "invalid role")
			}
			account.Role = *body.Role
		}
		admins := 0
		for id, current := range s.Accounts {
			if id == account.ID {
				current = account
			}
			if current.Enabled && current.Role == "admin" {
				admins++
			}
		}
		if admins == 0 {
			return fail(409, "retain at least one enabled administrator")
		}
		s.Accounts[account.ID] = account
		revokeSessions(s, account.ID)
		result = account.Account
		return nil
	})
	if err != nil {
		failure(w, err)
		return
	}
	respond(w, 200, result)
}
func (a *App) password(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Password string `json:"password"`
	}
	if err := decode(w, r, &body); err != nil {
		failure(w, err)
		return
	}
	hash, err := domain.HashPassword(body.Password)
	if err != nil {
		failure(w, fail(400, err.Error()))
		return
	}
	err = a.mutate(r, true, func(s *domain.State) error {
		account, ok := s.Accounts[r.PathValue("id")]
		if !ok {
			return fail(404, "account not found")
		}
		account.PasswordHash = hash
		s.Accounts[account.ID] = account
		revokeSessions(s, account.ID)
		return nil
	})
	if err != nil {
		failure(w, err)
		return
	}
	respond(w, 204, nil)
}

type adminAccount struct {
	domain.Account
	PlayerID string `json:"playerId"`
}

// Only an explicitly trusted immediate peer may supply forwarding information.
// Walk from the socket toward the client, stopping at the first untrusted hop.
func (a *App) loginClientIP(r *http.Request) (string, error) {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return "", err
	}
	peer, err := netip.ParseAddr(host)
	if err != nil {
		return "", err
	}
	trusted := func(ip netip.Addr) bool {
		for _, address := range a.config.TrustedProxyIPs {
			proxy, err := netip.ParseAddr(address)
			if err == nil && proxy.Unmap() == ip.Unmap() {
				return true
			}
		}
		return false
	}
	forwarded := strings.Join(r.Header.Values("X-Forwarded-For"), ",")
	if !trusted(peer) || forwarded == "" {
		return peer.Unmap().String(), nil
	}
	if len(forwarded) > 4096 {
		return "", fmt.Errorf("forwarding chain too long")
	}
	parts := strings.Split(forwarded, ",")
	if len(parts) > 32 {
		return "", fmt.Errorf("forwarding chain too long")
	}
	addresses := make([]netip.Addr, len(parts))
	for i, part := range parts {
		address, err := netip.ParseAddr(strings.TrimSpace(part))
		if err != nil {
			return "", err
		}
		addresses[i] = address.Unmap()
	}
	for i := len(addresses) - 1; i >= 0 && trusted(peer); i-- {
		peer = addresses[i]
	}
	return peer.Unmap().String(), nil
}
