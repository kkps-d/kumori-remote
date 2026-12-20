package agent

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	_ "golang.org/x/image/webp"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"net/url"
	"path"
	"strings"
	"time"
)

var ErrInvalidArtwork = errors.New("invalid or oversized raster artwork")

// CoverID hides the repository path while keeping artwork independent of fetch
// success, metrics and launch revision calculation.
func CoverID(e Entry) string {
	if !repositoryArtworkPath(e.Definition.Cover) {
		return ""
	}
	sum := sha256.Sum256([]byte(e.Definition.ID + "\x00" + e.Definition.Version + "\x00" + e.Definition.Cover))
	return hex.EncodeToString(sum[:])
}
func repositoryArtworkPath(source string) bool {
	u, err := url.Parse(source)
	return err == nil && u.Scheme == "" && u.Host == "" && u.RawQuery == "" && u.Fragment == "" && strings.HasPrefix(u.Path, "/api/v1/artwork/") && !strings.Contains(strings.TrimPrefix(u.Path, "/api/v1/artwork/"), "/") && u.RawPath == "" && path.Clean(u.Path) == u.Path && strings.TrimPrefix(u.Path, "/api/v1/artwork/") != ""
}
func (r Repository) Artwork(ctx context.Context, e Entry) ([]byte, error) {
	if CoverID(e) == "" {
		return nil, fmt.Errorf("repository artwork unavailable")
	}
	request, err := http.NewRequestWithContext(ctx, "GET", strings.TrimRight(r.URL, "/")+e.Definition.Cover, nil)
	if err != nil {
		return nil, err
	}
	request.Header.Set("Authorization", "Bearer "+r.Token)
	client := http.Client{Timeout: 10 * time.Second}
	if r.Client != nil {
		client = *r.Client
	}
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	response, err := client.Do(request)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	if response.StatusCode != 200 {
		return nil, fmt.Errorf("repository artwork unavailable")
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, 5<<20+1))
	if err != nil {
		return nil, err
	}
	if len(data) > 5<<20 {
		return nil, ErrInvalidArtwork
	}
	config, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || config.Width < 1 || config.Height < 1 || config.Width > 10000 || config.Height > 10000 || int64(config.Width)*int64(config.Height) > 16_000_000 {
		return nil, ErrInvalidArtwork
	}
	if _, _, err := image.Decode(bytes.NewReader(data)); err != nil {
		return nil, ErrInvalidArtwork
	}
	return data, nil
}
func (m *Manager) CoverIDs() []string {
	m.mu.Lock()
	defer m.mu.Unlock()
	var ids []string
	for _, e := range m.catalogEntries {
		if id := CoverID(e); id != "" {
			ids = append(ids, id)
		}
	}
	return ids
}
func (m *Manager) Artwork(ctx context.Context, id string) ([]byte, error) {
	m.mu.Lock()
	var entry Entry
	for _, e := range m.catalogEntries {
		if CoverID(e) == id {
			entry = clone(e)
			break
		}
	}
	source, ok := m.catalog.(interface {
		Artwork(context.Context, Entry) ([]byte, error)
	})
	m.mu.Unlock()
	if !ok || entry.Definition.ID == "" {
		return nil, fmt.Errorf("artwork source unavailable")
	}
	return source.Artwork(ctx, entry)
}
