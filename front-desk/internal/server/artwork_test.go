package server

import (
	"bytes"
	"context"
	"image"
	"image/png"
	"io"
	"net/http"
	"path/filepath"
	"strings"
	"testing"

	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
)

func TestArtworkAuthenticationFencingAndCache(t *testing.T) {
	f := setup(t)
	f.account(t, "alice", "save")
	token := f.enroll(t)
	node := startAuthority(t, f, token, filepath.Join(t.TempDir(), "ledger.json"))
	eventually(t, f.ready)
	id := strings.Repeat("a", 64)
	if err := f.store.Transact(context.Background(), func(s *domain.State) error {
		entry := s.Observation.Catalog["openarena"]
		entry.CoverID = id
		s.Observation.Catalog["openarena"] = entry
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	var data bytes.Buffer
	if err := png.Encode(&data, image.NewRGBA(image.Rect(0, 0, 4, 4))); err != nil {
		t.Fatal(err)
	}
	upload := func(credential, connection, identity string, body []byte, want int) {
		t.Helper()
		request, _ := http.NewRequest("PUT", f.http.URL+"/api/v1/authority/artwork/"+identity, bytes.NewReader(body))
		request.Header.Set("Authorization", "Bearer "+credential)
		request.Header.Set("X-Kumori-Connection-Id", connection)
		response, err := http.DefaultClient.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		defer response.Body.Close()
		if response.StatusCode != want {
			message, _ := io.ReadAll(response.Body)
			t.Fatalf("upload got %d want %d: %s", response.StatusCode, want, message)
		}
	}
	upload("wrong", node.id, id, data.Bytes(), 401)
	upload(token, "old-connection", id, data.Bytes(), 409)
	upload(token, node.id, strings.Repeat("b", 64), data.Bytes(), 409)
	upload(token, node.id, id, []byte("not an image"), 400)
	upload(token, node.id, id, bytes.Repeat([]byte("x"), 5<<20+1), 413)
	upload(token, node.id, id, data.Bytes(), 204)
	player := newBrowser(t, f.http.URL, "alice")
	catalog := player.expect(t, "GET", "/api/v1/catalog", "", nil, 200)
	if !strings.Contains(string(catalog), "/api/v1/artwork/"+id) {
		t.Fatal("catalog omitted safe cover URL")
	}
	response, err := player.client.Get(f.http.URL + "/api/v1/artwork/" + id)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(response.Body)
	response.Body.Close()
	if response.StatusCode != 200 || !bytes.Equal(body, data.Bytes()) || response.Header.Get("Content-Type") != "image/png" {
		t.Fatal("artwork did not round trip")
	}
	request, _ := http.NewRequest("GET", f.http.URL+"/api/v1/artwork/"+id, nil)
	request.Header.Set("If-None-Match", response.Header.Get("ETag"))
	cached, err := player.client.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	cached.Body.Close()
	if cached.StatusCode != 304 {
		t.Fatal("conditional artwork request not cached")
	}
	anonymous, err := http.Get(f.http.URL + "/api/v1/artwork/" + id)
	if err != nil {
		t.Fatal(err)
	}
	anonymous.Body.Close()
	if anonymous.StatusCode != 401 {
		t.Fatal("artwork was public")
	}
	f.app.mu.Lock()
	f.app.link = nil
	f.app.mu.Unlock()
	upload(token, node.id, id, data.Bytes(), 409)
}
