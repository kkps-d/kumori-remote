package agent

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"io"
	"net"
	"net/http"
	"net/url"
	"path"
	"sort"
	"strconv"
	"strings"
	"time"
)

type Repository struct {
	URL    string
	Token  string
	Client *http.Client
}

func (r Repository) List(ctx context.Context) ([]Entry, error) {
	request, err := http.NewRequestWithContext(ctx, "GET", strings.TrimRight(r.URL, "/")+"/api/v1/catalog", nil)
	if err != nil {
		return nil, err
	}
	request.Header.Set("Authorization", "Bearer "+r.Token)
	client := r.Client
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	}
	response, err := client.Do(request)
	if err != nil {
		return nil, fmt.Errorf("catalog unavailable: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode != 200 {
		return nil, fmt.Errorf("catalog returned HTTP %d", response.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, 4<<20+1))
	if err != nil {
		return nil, err
	}
	if len(data) > 4<<20 {
		return nil, fmt.Errorf("catalog exceeds 4 MiB")
	}
	var entries []Entry
	if err := json.Unmarshal(data, &entries); err != nil {
		return nil, fmt.Errorf("invalid catalog: %w", err)
	}
	seen := map[string]bool{}
	for _, e := range entries {
		if err := ValidateEntry(e); err != nil {
			return nil, fmt.Errorf("invalid catalog entry: %w", err)
		}
		if seen[e.Definition.ID] {
			return nil, fmt.Errorf("duplicate catalog software")
		}
		seen[e.Definition.ID] = true
	}
	return entries, nil
}
func ValidateEntry(e Entry) error {
	d, s := e.Definition, e.Storage
	if err := protocol.ValidateImage(d.Image, ""); err != nil {
		return err
	}
	if !ValidID(d.ID) || !ValidID(d.Version) || d.Name == "" || d.Image == "" || strings.HasPrefix(d.Image, "-") || strings.ContainsAny(d.Image, " \t\r\n\x00") {
		return fmt.Errorf("invalid software identity or image")
	}
	if d.Platform == "" {
		return fmt.Errorf("missing software platform %q", d.Platform)
	}
	port, err := strconv.Atoi(s.Port)
	if err != nil || port < 1 || port > 65535 || s.Protocol != "nfs4" || s.Access != "read-only" || s.Export == "/" || !strings.HasPrefix(s.Export, "/") || path.Clean(s.Export) != s.Export || strings.ContainsAny(s.Export, ",\x00\r\n") {
		return fmt.Errorf("invalid read-only NFS storage")
	}
	if net.ParseIP(s.Server) == nil {
		if u, err := url.Parse("http://" + s.Server); err != nil || u.Hostname() != s.Server || !regexpHost(s.Server) {
			return fmt.Errorf("invalid NFS server")
		}
	}
	if len(d.Mounts) != 2 {
		return fmt.Errorf("expected software and player mounts")
	}
	purposes := map[string]bool{}
	paths := []string{}
	for _, m := range d.Mounts {
		if m.Purpose != "software" && m.Purpose != "player" || purposes[m.Purpose] || !strings.HasPrefix(m.ContainerPath, "/") || m.ContainerPath == "/" || path.Clean(m.ContainerPath) != m.ContainerPath || strings.ContainsAny(m.ContainerPath, ",\x00\r\n") {
			return fmt.Errorf("invalid mount")
		}
		purposes[m.Purpose] = true
		paths = append(paths, m.ContainerPath)
	}
	if paths[0] == paths[1] || strings.HasPrefix(paths[0], paths[1]+"/") || strings.HasPrefix(paths[1], paths[0]+"/") {
		return fmt.Errorf("overlapping mounts")
	}
	p := d.Launch
	if _, err := ResolveDisplay(p, nil); err != nil {
		return fmt.Errorf("invalid launch profile: %w", err)
	}
	if len(p.Arguments) > 100 || len(p.Environment) > 100 {
		return fmt.Errorf("invalid launch profile")
	}
	for key, value := range p.Environment {
		if !validEnv(key) || strings.ContainsRune(value, 0) || reservedEnv(key) {
			return fmt.Errorf("unsupported launch environment key %q", key)
		}
	}
	for _, arg := range p.Arguments {
		if strings.ContainsRune(arg, 0) {
			return fmt.Errorf("invalid argument")
		}
	}
	return nil
}
func regexpHost(s string) bool {
	if s == "" {
		return false
	}
	for _, r := range s {
		if !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '.' || r == '-') {
			return false
		}
	}
	return true
}
func validEnv(s string) bool {
	if s == "" {
		return false
	}
	for i, r := range s {
		if !(r >= 'A' && r <= 'Z' || r >= 'a' && r <= 'z' || r == '_' || i > 0 && r >= '0' && r <= '9') {
			return false
		}
	}
	return true
}
func reservedEnv(s string) bool {
	return s == "KUMORI_VIRTUAL_GAMEPAD" || s == "KUMORI_GAMEPAD_PORT" || strings.HasPrefix(s, "VIRTUAL_GAMEPAD_") || strings.HasPrefix(s, "GAME_STREAM_") || strings.HasPrefix(s, "CONTAINERZ_AGENT_") || s == "DISPLAY_WIDTH" || s == "DISPLAY_HEIGHT" || s == "DISPLAY_FPS" || s == "ENABLE_SSH" || s == "LD_PRELOAD"
}

// CatalogRevision covers the complete validated launch input, not its public
// projection. Sorting makes repository ordering irrelevant to the digest.
func CatalogRevision(entries []Entry) (string, error) {
	entries = clone(entries)
	if entries == nil {
		entries = []Entry{}
	}
	sort.Slice(entries, func(i, j int) bool { return entries[i].Definition.ID < entries[j].Definition.ID })
	for i, e := range entries {
		if err := ValidateEntry(e); err != nil {
			return "", err
		}
		if i > 0 && entries[i-1].Definition.ID == e.Definition.ID {
			return "", fmt.Errorf("duplicate catalog software")
		}
	}
	// Version the public projection too: upgrading an older node that reported
	// no artwork must publish a new revision before adding cover references.
	data, err := json.Marshal(struct {
		Projection string  `json:"projection"`
		Entries    []Entry `json:"entries"`
	}{"catalog-with-artwork-v1", entries})
	if err != nil {
		return "", err
	}
	// Canonicalize RawMessage objects without rounding JSON numeric values.
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.UseNumber()
	var canonical any
	if err := decoder.Decode(&canonical); err != nil {
		return "", err
	}
	data, err = json.Marshal(canonical)
	if err != nil {
		return "", err
	}
	digest := sha256.Sum256(data)
	return hex.EncodeToString(digest[:]), nil
}
