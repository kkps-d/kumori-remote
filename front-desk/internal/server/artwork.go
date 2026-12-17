package server

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"strings"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
	_ "golang.org/x/image/webp"
)

func coverURL(id string) string {
	if id == "" {
		return ""
	}
	return "/api/v1/artwork/" + id
}
func publishedCover(s domain.State, id string) bool {
	for _, entry := range s.Observation.Catalog {
		if entry.CoverID == id && id != "" {
			return true
		}
	}
	return false
}
func (a *App) uploadArtwork(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !protocol.ValidCoverID(id) {
		failure(w, fail(400, "invalid artwork identity"))
		return
	}
	token := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	connection := r.Header.Get("X-Kumori-Connection-Id")
	authorize := func(s domain.State) error {
		authority, ok := tokenAuthority(s, token)
		if !ok || !authority.Enabled {
			return fail(401, "execution authority credential rejected")
		}
		if a.link == nil || a.link.id != connection || !a.link.synced || a.link.snapshot != nil || s.Observation.ConnectionID != connection || !publishedCover(s, id) {
			return fail(409, "artwork requires current acknowledged catalog")
		}
		return nil
	}
	a.mu.Lock()
	state, err := a.repo.Read(r.Context())
	if err == nil {
		err = authorize(state)
	}
	a.mu.Unlock()
	if err != nil {
		failure(w, err)
		return
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 5<<20))
	if err != nil {
		failure(w, fail(413, "artwork exceeds 5 MiB"))
		return
	}
	config, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || config.Width < 1 || config.Height < 1 || config.Width > 10000 || config.Height > 10000 || int64(config.Width)*int64(config.Height) > 16_000_000 {
		failure(w, fail(400, "unsupported or oversized raster artwork"))
		return
	}
	if _, _, err := image.Decode(bytes.NewReader(data)); err != nil {
		failure(w, fail(400, "malformed raster artwork"))
		return
	}
	mime := map[string]string{"png": "image/png", "jpeg": "image/jpeg", "gif": "image/gif", "webp": "image/webp"}[format]
	if mime == "" {
		failure(w, fail(400, "unsupported artwork format"))
		return
	}
	digest := sha256.Sum256(data)
	a.mu.Lock()
	err = a.repo.PutArtwork(r.Context(), id, domain.Artwork{Data: data, ContentType: mime, Digest: hex.EncodeToString(digest[:])}, authorize)
	a.mu.Unlock()
	if err != nil {
		failure(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
func (a *App) artwork(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	state, err := a.repo.Read(r.Context())
	if err != nil {
		failure(w, err)
		return
	}
	if !publishedCover(state, id) {
		failure(w, fail(404, "artwork not found"))
		return
	}
	artwork, err := a.repo.Artwork(r.Context(), id)
	if err != nil {
		if errors.Is(err, domain.ErrArtworkNotFound) {
			failure(w, fail(404, "artwork unavailable"))
		} else {
			failure(w, err)
		}
		return
	}
	etag := `"` + artwork.Digest + `"`
	w.Header().Set("ETag", etag)
	w.Header().Set("Cache-Control", "private, no-cache")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Type", artwork.ContentType)
	if r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(304)
		return
	}
	_, _ = w.Write(artwork.Data)
}
