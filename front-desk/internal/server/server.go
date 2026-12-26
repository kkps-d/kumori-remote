package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"sync"
	"time"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
)

type Config struct {
	TrustedProxyIPs []string `json:"trusted_proxy_ips,omitempty"`
	TURNAddress     string   `json:"turn_address,omitempty"`
	TURNSecretFile  string   `json:"turn_secret_file,omitempty"`
	UIDirectory     string   `json:"ui_directory,omitempty"`
	Origin          string   `json:"public_origin"`
	Listen          string   `json:"listen"`
	StateDirectory  string   `json:"state_directory"`
	Development     bool     `json:"development"`
}

func (c *Config) Validate() error {
	for _, address := range c.TrustedProxyIPs {
		if _, err := netip.ParseAddr(address); err != nil {
			return fmt.Errorf("trusted_proxy_ips requires literal IP addresses")
		}
	}
	u, err := url.Parse(c.Origin)
	if err != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.Path != "" {
		return fmt.Errorf("public_origin must be an origin without path or credentials")
	}
	ip := net.ParseIP(u.Hostname())
	if u.Scheme != "https" && !(c.Development && u.Scheme == "http" && ip != nil && ip.IsLoopback()) {
		return fmt.Errorf("HTTPS public_origin is required outside explicit loopback development")
	}
	if c.Listen == "" {
		c.Listen = "127.0.0.1:8080"
	}
	if c.StateDirectory == "" {
		return fmt.Errorf("state_directory is required")
	}
	return nil
}

type loginBucket struct {
	Failures int
	Pending  int
	Until    time.Time
}
type App struct {
	turn               *turnConfig
	viewers            map[string]*viewerSession
	streamers          map[string]*streamerLink
	streamerGeneration uint64
	repo               domain.Repository
	config             Config
	mu                 sync.Mutex
	link               *authorityLink
	lobby              *lobbyLink
	attempts           map[string]loginBucket
	hashing            chan struct{}
	dummyHash          string
}

func New(repo domain.Repository, config Config) (*App, error) {
	if err := validateUI(config.UIDirectory); err != nil {
		return nil, fmt.Errorf("ui_directory must contain a built index.html: %w", err)
	}
	if err := config.Validate(); err != nil {
		return nil, err
	}
	turn, err := loadTURN(config)
	if err != nil {
		return nil, err
	}
	hash, err := domain.HashPassword("missing-account-dummy-password")
	if err != nil {
		return nil, err
	}
	return &App{turn: turn, viewers: map[string]*viewerSession{}, streamers: map[string]*streamerLink{}, repo: repo, config: config, attempts: map[string]loginBucket{}, hashing: make(chan struct{}, 2), dummyHash: hash}, nil
}
func (a *App) Close() {
	a.mu.Lock()
	defer a.mu.Unlock()
	for _, streamer := range a.streamers {
		streamer.conn.CloseNow()
	}
	a.streamers = map[string]*streamerLink{}
	if a.link != nil {
		a.link.conn.CloseNow()
		a.link = nil
	}
}

type apiError struct {
	Status  int
	Message string
}

func (e *apiError) Error() string           { return e.Message }
func fail(status int, message string) error { return &apiError{status, message} }
func respond(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if value != nil {
		_ = json.NewEncoder(w).Encode(value)
	}
}
func failure(w http.ResponseWriter, err error) {
	var api *apiError
	if errors.As(err, &api) {
		respond(w, api.Status, map[string]string{"error": api.Message})
		return
	}
	respond(w, 503, map[string]string{"error": "service persistence is unavailable"})
}
func decode(w http.ResponseWriter, r *http.Request, value any) error {
	contentType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || contentType != "application/json" {
		return fail(415, "use application/json")
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(value); err != nil {
		return fail(400, "invalid JSON request")
	}
	var extra any
	if err := decoder.Decode(&extra); err != io.EOF {
		return fail(400, "provide one JSON request")
	}
	return nil
}

type principal struct {
	Account     domain.Account
	SessionHash string
}
type contextKey struct{}

func actor(r *http.Request) principal { return r.Context().Value(contextKey{}).(principal) }
func (a *App) protected(admin bool, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		cookie, err := r.Cookie("kumori_session")
		if err != nil {
			failure(w, fail(401, "sign in to continue"))
			return
		}
		state, err := a.repo.Read(r.Context())
		if err != nil {
			failure(w, err)
			return
		}
		hash := domain.Digest(cookie.Value)
		session, ok := state.Sessions[hash]
		account, exists := state.Accounts[session.AccountID]
		if !ok || !exists || !account.Enabled || !time.Now().Before(session.Expires) {
			failure(w, fail(401, "sign in to continue"))
			return
		}
		if admin && account.Role != "admin" {
			failure(w, fail(403, "administrator access required"))
			return
		}
		if r.Method != "GET" && r.Method != "HEAD" {
			if r.Header.Get("Origin") != "" && r.Header.Get("Origin") != a.config.Origin {
				failure(w, fail(403, "origin rejected"))
				return
			}
			if r.Header.Get("X-CSRF-Token") == "" || !equalDigest(domain.Digest(r.Header.Get("X-CSRF-Token")), domain.Digest(session.CSRF)) {
				failure(w, fail(403, "CSRF token required"))
				return
			}
		}
		next(w, r.WithContext(context.WithValue(r.Context(), contextKey{}, principal{account.Account, hash})))
	}
}

// Recheck current authorization inside each mutation transaction.
func (a *App) mutate(r *http.Request, admin bool, fn func(*domain.State) error) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	p := actor(r)
	return a.repo.Transact(r.Context(), func(s *domain.State) error {
		account, ok := s.Accounts[p.Account.ID]
		session, exists := s.Sessions[p.SessionHash]
		if !ok || !account.Enabled || !exists || session.AccountID != account.ID || !time.Now().Before(session.Expires) {
			return fail(401, "sign in to continue")
		}
		if admin && account.Role != "admin" {
			return fail(403, "administrator access required")
		}
		return fn(s)
	})
}
func (a *App) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/v1/auth/login", a.login)
	mux.HandleFunc("GET /api/v1/auth/session", a.protected(false, a.session))
	mux.HandleFunc("GET /api/v1/preferences/controller", a.protected(false, a.controllerPreferences))
	mux.HandleFunc("PUT /api/v1/preferences/controller", a.protected(false, a.controllerPreferences))
	mux.HandleFunc("POST /api/v1/auth/logout", a.protected(false, a.logout))
	mux.HandleFunc("GET /api/v1/admin/accounts", a.protected(true, a.accounts))
	mux.HandleFunc("POST /api/v1/admin/accounts", a.protected(true, a.createAccount))
	mux.HandleFunc("PATCH /api/v1/admin/accounts/{id}", a.protected(true, a.updateAccount))
	mux.HandleFunc("POST /api/v1/admin/accounts/{id}/password", a.protected(true, a.password))
	mux.HandleFunc("GET /api/v1/admin/authority", a.protected(true, a.authority))
	mux.HandleFunc("POST /api/v1/admin/authority", a.protected(true, a.enroll))
	mux.HandleFunc("PATCH /api/v1/admin/authority", a.protected(true, a.updateAuthority))
	mux.HandleFunc("POST /api/v1/admin/authority/token", a.protected(true, a.rotateToken))
	mux.HandleFunc("GET /api/v1/admin/workloads", a.protected(true, a.workloads))
	mux.HandleFunc("POST /api/v1/admin/play", a.protected(true, a.play))
	mux.HandleFunc("POST /api/v1/admin/workloads/{id}/stop", a.protected(true, a.stop))
	mux.HandleFunc("GET /api/v1/catalog", a.protected(false, a.games))
	mux.HandleFunc("GET /api/v1/lobbies", a.protected(false, a.lobbies))
	mux.HandleFunc("POST /api/v1/lobbies/{action}", a.protected(false, a.lobbies))
	mux.HandleFunc("GET "+protocol.LobbyEndpoint, a.connectLobbies)
	mux.HandleFunc("POST /api/v1/play", a.protected(false, a.play))
	mux.HandleFunc("GET /api/v1/workloads", a.protected(false, a.playerWorkloads))
	mux.HandleFunc("POST /api/v1/workloads/{id}/stop", a.protected(false, a.stop))
	for _, route := range []string{
		"GET /api/v1/workloads/{id}/stream/status", "GET /api/v1/workloads/{id}/stream/ice", "POST /api/v1/workloads/{id}/stream/offer",
		"GET /api/v1/workloads/{id}/stream/sessions/{sessionId}", "PATCH /api/v1/workloads/{id}/stream/sessions/{sessionId}", "DELETE /api/v1/workloads/{id}/stream/sessions/{sessionId}",
		"GET /api/v1/workloads/{id}/stream/sessions/{sessionId}/stats", "GET /api/v1/workloads/{id}/stream/sessions/{sessionId}/events",
	} {
		mux.HandleFunc(route, a.protected(false, a.stream))
	}
	for _, method := range []string{"POST", "DELETE"} {
		mux.HandleFunc(method+" /api/v1/workloads/{id}/stream/sessions/{sessionId}/controller", a.protected(false, a.manageController))
	}
	for _, action := range []string{"redeem", "offer"} {
		mux.HandleFunc("POST /api/v1/controllers/{sessionId}/"+action, func(w http.ResponseWriter, r *http.Request) {
			r.SetPathValue("action", action)
			a.phoneController(w, r)
		})
	}
	mux.HandleFunc("GET /api/v1/authority/connect", a.connect)
	mux.HandleFunc("PUT /api/v1/authority/artwork/{id}", a.uploadArtwork)
	mux.HandleFunc("PUT /api/v1/authority/streamers/{id}", a.uploadStreamer)
	mux.HandleFunc("GET /api/agents/connect/{id}", a.connectStreamer)
	mux.HandleFunc("GET /api/v1/artwork/{id}", a.protected(false, a.artwork))
	if a.config.UIDirectory != "" {
		mux.Handle("/", uiHandler(a.config.UIDirectory))
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		mux.ServeHTTP(w, r)
	})
}
func isAdminRoute(r *http.Request) bool { return strings.HasPrefix(r.URL.Path, "/api/v1/admin/") }
