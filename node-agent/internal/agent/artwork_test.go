package agent

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestArtworkReferenceAndCredentialScope(t *testing.T) {
	e := testEntry()
	e.Definition.Cover = "/api/v1/artwork/cover.png"
	id := CoverID(e)
	if len(id) != 64 || WireCatalog(e).CoverID != id {
		t.Fatal("missing opaque artwork identity")
	}
	targetHits := 0
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { targetHits++ }))
	defer target.Close()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer catalog-secret" {
			t.Error("missing catalog credential")
		}
		http.Redirect(w, r, target.URL, http.StatusFound)
	}))
	defer server.Close()
	repo := Repository{URL: server.URL, Token: "catalog-secret"}
	if _, err := repo.Artwork(context.Background(), e); err == nil || targetHits != 0 {
		t.Fatal("artwork followed redirect")
	}
	for _, source := range []string{"https://external.example/cover.png", "//external/cover.png", "/api/v1/artwork/../secret", "/api/v1/artwork/a?token=secret"} {
		e.Definition.Cover = source
		if CoverID(e) != "" {
			t.Fatal("unsupported artwork source accepted", source)
		}
	}
}
