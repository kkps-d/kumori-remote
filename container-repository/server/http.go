package main

import (
	"bytes"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"io/fs"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/kkps-d/kumori-remote/container-repository/schema"
	"go.yaml.in/yaml/v3"
	_ "golang.org/x/image/webp"
)

type Config struct {
	ListenAddress string
	StorageRoot   string
	UIPath        string
	AdminPassword string
	CatalogToken  string
	NFSHost       string
	NFSExport     string
	NFSPort       string
	LANSubnet     string
}

type Session struct {
	CSRFToken string
	ExpiresAt time.Time
}

type loginAttempts struct {
	Count int
	Since time.Time
}

type App struct {
	store         *Store
	config        Config
	mu            sync.Mutex
	sessions      map[string]Session
	loginAttempts map[string]loginAttempts
}

func newApp(store *Store, config Config) *App {
	return &App{store: store, config: config, sessions: map[string]Session{}, loginAttempts: map[string]loginAttempts{}}
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func writeError(w http.ResponseWriter, err error) {
	status := errorStatus(err)
	if status == 500 {
		slog.Error("repository request failed", "error", err)
		writeJSON(w, status, map[string]string{"error": "Repository storage operation failed. Check the service logs and retry."})
		return
	}
	writeJSON(w, status, map[string]string{"error": err.Error()})
}

func readBody(w http.ResponseWriter, r *http.Request, maximum int64) ([]byte, error) {
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maximum))
	if err != nil {
		return nil, problem(400, "Request body is too large or unreadable")
	}
	return data, nil
}

func decodeBody(w http.ResponseWriter, r *http.Request, value any) error {
	data, err := readBody(w, r, 1<<20)
	if err != nil {
		return err
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(value); err != nil {
		return problem(400, "Invalid JSON request: %v", err)
	}
	if decoder.Decode(new(any)) != io.EOF {
		return problem(400, "Provide exactly one JSON object")
	}
	return nil
}

func equalSecret(first, second string) bool {
	firstHash, secondHash := sha256.Sum256([]byte(first)), sha256.Sum256([]byte(second))
	return subtle.ConstantTimeCompare(firstHash[:], secondHash[:]) == 1
}

func (a *App) session(r *http.Request) (Session, bool) {
	cookie, err := r.Cookie("kumori_repository_session")
	if err != nil {
		return Session{}, false
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	session, exists := a.sessions[cookie.Value]
	if !exists || time.Now().After(session.ExpiresAt) {
		delete(a.sessions, cookie.Value)
		return Session{}, false
	}
	return session, true
}

func sameOrigin(r *http.Request) bool {
	if origin := r.Header.Get("Origin"); origin != "" {
		parsed, err := url.Parse(origin)
		return err == nil && parsed.Host == r.Host && (parsed.Scheme == "http" || parsed.Scheme == "https")
	}
	return r.Header.Get("Sec-Fetch-Site") != "cross-site"
}

func (a *App) handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		if _, err := os.Stat(filepath.Join(a.store.root, "software")); err != nil {
			writeJSON(w, 503, map[string]string{"status": "storage-unavailable"})
			return
		}
		writeJSON(w, 200, map[string]string{"status": "ok"})
	})
	mux.HandleFunc("POST /api/v1/login", a.login)
	mux.HandleFunc("GET /api/v1/session", func(w http.ResponseWriter, r *http.Request) {
		session, valid := a.session(r)
		if !valid {
			writeJSON(w, 401, map[string]string{"error": "Sign in to administer the repository"})
			return
		}
		writeJSON(w, 200, map[string]string{"csrf_token": session.CSRFToken})
	})
	protected := http.NewServeMux()
	protected.HandleFunc("POST /api/v1/logout", a.logout)
	protected.HandleFunc("GET /api/v1/schema", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/schema+json")
		_, _ = w.Write(schema.Software)
	})
	protected.HandleFunc("GET /api/v1/software", func(w http.ResponseWriter, r *http.Request) { writeJSON(w, 200, a.store.list()) })
	protected.HandleFunc("POST /api/v1/validate", func(w http.ResponseWriter, r *http.Request) {
		data, err := readBody(w, r, 1<<20)
		if err != nil {
			writeError(w, err)
			return
		}
		definition, err := parseDefinition(data, a.store.validator)
		if err != nil {
			writeError(w, err)
			return
		}
		writeJSON(w, 200, definition)
	})
	protected.HandleFunc("POST /api/v1/software", a.createSoftware)
	protected.HandleFunc("DELETE /api/v1/software/{software}", a.deleteSoftware)
	protected.HandleFunc("POST /api/v1/software/{software}/versions", a.createVersion)
	protected.HandleFunc("PUT /api/v1/software/{software}/versions/{version}", a.editVersion)
	protected.HandleFunc("DELETE /api/v1/software/{software}/versions/{version}", a.deleteVersion)
	protected.HandleFunc("GET /api/v1/software/{software}/versions/{version}/yaml", a.exportYAML)
	protected.HandleFunc("POST /api/v1/software/{software}/versions/{version}/activate", a.activate)
	protected.HandleFunc("DELETE /api/v1/software/{software}/versions/{version}/installation", a.deleteInstallation)
	protected.HandleFunc("POST /api/v1/software/{software}/versions/{version}/operations", a.startOperation)
	protected.HandleFunc("GET /api/v1/staging", func(w http.ResponseWriter, r *http.Request) {
		directories, err := a.store.stagingDirectories()
		if err != nil {
			writeError(w, err)
			return
		}
		writeJSON(w, 200, directories)
	})
	protected.HandleFunc("GET /api/v1/operations", func(w http.ResponseWriter, r *http.Request) { writeJSON(w, 200, a.store.operationList()) })
	protected.HandleFunc("GET /api/v1/storage", a.storage)
	protected.HandleFunc("GET /api/v1/catalog", a.catalog)
	protected.HandleFunc("POST /api/v1/artwork", a.uploadArtwork)
	protected.HandleFunc("GET /api/v1/artwork/{name}", a.artwork)
	mux.Handle("/api/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		readOnly := r.Method == http.MethodGet && (r.URL.Path == "/api/v1/catalog" || strings.HasPrefix(r.URL.Path, "/api/v1/artwork/"))
		if readOnly && strings.HasPrefix(r.Header.Get("Authorization"), "Bearer ") && a.config.CatalogToken != "" && equalSecret(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "), a.config.CatalogToken) {
			protected.ServeHTTP(w, r)
			return
		}
		session, valid := a.session(r)
		if !valid {
			writeJSON(w, 401, map[string]string{"error": "Sign in to administer the repository"})
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead && (!sameOrigin(r) || !equalSecret(r.Header.Get("X-CSRF-Token"), session.CSRFToken)) {
			writeJSON(w, 403, map[string]string{"error": "Request verification failed. Reload the page and retry."})
			return
		}
		protected.ServeHTTP(w, r)
	}))
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			http.FileServer(http.Dir(a.config.UIPath)).ServeHTTP(w, r)
			return
		}
		http.ServeFile(w, r, filepath.Join(a.config.UIPath, "index.html"))
	})
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "same-origin")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'")
		mux.ServeHTTP(w, r)
	})
}

func (a *App) login(w http.ResponseWriter, r *http.Request) {
	if !sameOrigin(r) {
		writeJSON(w, 403, map[string]string{"error": "Sign in from the repository's own page"})
		return
	}
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	a.mu.Lock()
	attempts := a.loginAttempts[host]
	if time.Since(attempts.Since) > time.Minute {
		attempts = loginAttempts{Since: time.Now()}
	}
	attempts.Count++
	a.loginAttempts[host] = attempts
	a.mu.Unlock()
	if attempts.Count > 10 {
		writeJSON(w, 429, map[string]string{"error": "Too many sign-in attempts. Wait one minute and retry."})
		return
	}
	var request struct {
		Password string `json:"password"`
	}
	if err := decodeBody(w, r, &request); err != nil {
		writeError(w, err)
		return
	}
	if !equalSecret(request.Password, a.config.AdminPassword) {
		writeJSON(w, 401, map[string]string{"error": "Incorrect admin password"})
		return
	}
	token := randomID()
	session := Session{CSRFToken: randomID(), ExpiresAt: time.Now().Add(12 * time.Hour)}
	a.mu.Lock()
	for id, existing := range a.sessions {
		if time.Now().After(existing.ExpiresAt) {
			delete(a.sessions, id)
		}
	}
	a.sessions[token] = session
	delete(a.loginAttempts, host)
	a.mu.Unlock()
	http.SetCookie(w, &http.Cookie{Name: "kumori_repository_session", Value: token, Path: "/", HttpOnly: true, Secure: r.TLS != nil, SameSite: http.SameSiteStrictMode, MaxAge: 12 * 60 * 60})
	writeJSON(w, 200, map[string]string{"csrf_token": session.CSRFToken})
}

func (a *App) logout(w http.ResponseWriter, r *http.Request) {
	if cookie, err := r.Cookie("kumori_repository_session"); err == nil {
		a.mu.Lock()
		delete(a.sessions, cookie.Value)
		a.mu.Unlock()
	}
	http.SetCookie(w, &http.Cookie{Name: "kumori_repository_session", Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode, MaxAge: -1})
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func versionPath(r *http.Request) (string, string, error) {
	id, version := r.PathValue("software"), r.PathValue("version")
	if !validIdentifier(id) || (version != "" && !validIdentifier(version)) {
		return "", "", problem(400, "Invalid software ID or version")
	}
	return id, version, nil
}

func (a *App) createSoftware(w http.ResponseWriter, r *http.Request) {
	data, err := readBody(w, r, 1<<20)
	if err != nil {
		writeError(w, err)
		return
	}
	definition, err := parseDefinition(data, a.store.validator)
	if err == nil {
		err = a.store.update(definition, true)
	}
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 201, definition)
}

func (a *App) editVersion(w http.ResponseWriter, r *http.Request) {
	id, version, err := versionPath(r)
	if err != nil {
		writeError(w, err)
		return
	}
	data, err := readBody(w, r, 1<<20)
	if err != nil {
		writeError(w, err)
		return
	}
	definition, err := parseDefinition(data, a.store.validator)
	if err == nil && (definition.SoftwareID != id || definition.SoftwareVersion != version) {
		err = problem(400, "Editing cannot change software ID or version; create a named version explicitly")
	}
	if err == nil {
		err = a.store.update(definition, false)
	}
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 200, definition)
}

func (a *App) createVersion(w http.ResponseWriter, r *http.Request) {
	id, _, err := versionPath(r)
	if err != nil {
		writeError(w, err)
		return
	}
	var request struct {
		SourceVersion string `json:"source_version"`
		NewVersion    string `json:"software_version"`
	}
	if err := decodeBody(w, r, &request); err != nil {
		writeError(w, err)
		return
	}
	if !validIdentifier(request.NewVersion) {
		writeError(w, problem(400, "Choose a descriptive version using letters, numbers, periods, underscores or hyphens"))
		return
	}
	definition, err := a.store.definition(id, request.SourceVersion)
	if err == nil {
		definition.SoftwareVersion = request.NewVersion
		err = a.store.update(definition, true)
	}
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 201, definition)
}

func (a *App) exportYAML(w http.ResponseWriter, r *http.Request) {
	id, version, err := versionPath(r)
	if err != nil {
		writeError(w, err)
		return
	}
	definition, err := a.store.definition(id, version)
	if err != nil {
		writeError(w, err)
		return
	}
	data, err := yaml.Marshal(definition)
	if err != nil {
		writeError(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/yaml")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s-%s.yaml"`, id, version))
	_, _ = w.Write(data)
}

func (a *App) activate(w http.ResponseWriter, r *http.Request) {
	id, version, err := versionPath(r)
	if err == nil {
		err = a.store.activate(id, version)
	}
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) deleteSoftware(w http.ResponseWriter, r *http.Request)     { a.remove(w, r, false) }
func (a *App) deleteVersion(w http.ResponseWriter, r *http.Request)      { a.remove(w, r, false) }
func (a *App) deleteInstallation(w http.ResponseWriter, r *http.Request) { a.remove(w, r, true) }

func (a *App) remove(w http.ResponseWriter, r *http.Request, installationOnly bool) {
	id, version, err := versionPath(r)
	if err == nil {
		err = a.store.remove(id, version, installationOnly)
	}
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) startOperation(w http.ResponseWriter, r *http.Request) {
	id, version, err := versionPath(r)
	if err != nil {
		writeError(w, err)
		return
	}
	var request struct {
		Staging string `json:"staging_directory"`
	}
	if err := decodeBody(w, r, &request); err != nil {
		writeError(w, err)
		return
	}
	operation, err := a.store.startOperation(id, version, request.Staging)
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 202, operation)
}

func (a *App) catalog(w http.ResponseWriter, r *http.Request) {
	entries := []any{}
	for _, software := range a.store.list() {
		for _, version := range software.Versions {
			if version.Definition.SoftwareVersion != software.ActiveVersion || version.Status != "published" {
				continue
			}
			entries = append(entries, map[string]any{
				"definition":           version.Definition,
				"software_storage":     map[string]string{"server": a.config.NFSHost, "port": a.config.NFSPort, "export_path": strings.TrimSuffix(a.config.NFSExport, "/") + "/" + software.SoftwareID + "/" + software.ActiveVersion, "access": "read-only", "protocol": "nfs4"},
				"player_storage_owner": "node-plexus",
			})
		}
	}
	writeJSON(w, 200, entries)
}

func (a *App) uploadArtwork(w http.ResponseWriter, r *http.Request) {
	data, err := readBody(w, r, 5<<20)
	if err != nil {
		writeError(w, err)
		return
	}
	config, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || config.Width < 1 || config.Height < 1 || config.Width > 10000 || config.Height > 10000 {
		writeError(w, problem(400, "Upload a PNG, JPEG, GIF or WebP image up to 5 MiB and 10,000 pixels per side"))
		return
	}
	name := randomID() + "." + format
	if err := atomicWrite(filepath.Join(a.store.root, "state/artwork", name), data, 0o600); err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 201, map[string]string{"artwork_url": "/api/v1/artwork/" + name})
}

func (a *App) artwork(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	if filepath.Base(name) != name || !validIdentifier(name) {
		writeError(w, problem(400, "Invalid artwork name"))
		return
	}
	root, err := os.OpenRoot(filepath.Join(a.store.root, "state/artwork"))
	if err != nil {
		writeError(w, err)
		return
	}
	defer root.Close()
	file, err := root.Open(name)
	if errors.Is(err, fs.ErrNotExist) {
		writeError(w, problem(404, "Artwork not found"))
		return
	}
	if err != nil {
		writeError(w, err)
		return
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		writeError(w, err)
		return
	}
	http.ServeContent(w, r, name, info.ModTime(), file)
}
