package server

import (
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestStaticUIRoutesAndMissingAssets(t *testing.T) {
	dir := t.TempDir()
	_ = os.WriteFile(filepath.Join(dir, "index.html"), []byte("<html>application</html>"), 0600)
	_ = os.Mkdir(filepath.Join(dir, "assets"), 0700)
	_ = os.WriteFile(filepath.Join(dir, "assets", "app-hash.js"), []byte("test"), 0600)
	handler := uiHandler(dir)
	for _, path := range []string{"/", "/games", "/admin/accounts"} {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		if w.Code != 200 || !strings.Contains(w.Body.String(), "application") || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatal(path, w.Code)
		}
	}
	for _, path := range []string{"/api/v1/not-real", "/assets/missing.js", "/missing.png"} {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		if w.Code != 404 {
			t.Fatal(path, w.Code)
		}
	}
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, httptest.NewRequest("GET", "/assets/app-hash.js", nil))
	if w.Code != 200 || !strings.Contains(w.Header().Get("Cache-Control"), "immutable") {
		t.Fatal("asset cache headers")
	}
	if validateUI(filepath.Join(dir, "missing")) == nil {
		t.Fatal("missing UI accepted")
	}
}
