package agent

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestRepositoryAndLaunchValidation(t *testing.T) {
	entry := testEntry()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v1/catalog" || r.Header.Get("Authorization") != "Bearer private" {
			t.Error("catalog contract mismatch")
		}
		_ = json.NewEncoder(w).Encode([]Entry{entry})
	}))
	defer server.Close()
	repo := Repository{URL: server.URL, Token: "private"}
	entries, err := repo.List(context.Background())
	if err != nil || len(entries) != 1 {
		t.Fatalf("%+v %v", entries, err)
	}
	for _, mutate := range []func(*Entry){func(e *Entry) { e.Storage.Export = "/../escape" }, func(e *Entry) { e.Storage.Access = "read-write" }, func(e *Entry) { e.Definition.Mounts[1].ContainerPath = "/opt/openarena/profile" }, func(e *Entry) {
		e.Definition.Launch.Environment = map[string]string{"GAME_STREAM_LAUNCH_TOKEN": "secret"}
	}, func(e *Entry) { e.Definition.Image = "--privileged" }} {
		bad := clone(entry)
		mutate(&bad)
		if ValidateEntry(bad) == nil {
			t.Fatalf("invalid entry accepted: %+v", bad)
		}
	}
}
func TestRepositoryRejectsRedirectAndMalformedCatalog(t *testing.T) {
	for _, body := range []string{"not JSON", "[{}]"} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte(body)) }))
		_, err := (Repository{URL: server.URL, Token: "private"}).List(context.Background())
		server.Close()
		if err == nil {
			t.Fatal("malformed catalog accepted")
		}
	}
	target := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { t.Error("token followed redirect") }))
	defer target.Close()
	source := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, target.URL, 302) }))
	defer source.Close()
	if _, err := (Repository{URL: source.URL, Token: "private"}).List(context.Background()); err == nil {
		t.Fatal("redirect accepted")
	}
}
func TestConfigDefaultsAndValidation(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "node.json")
	write := func(url string) {
		t.Helper()
		data, _ := json.Marshal(Config{RegistryHost: "registry.example.test", RegistryCredentialsFile: "registry.json", NodeID: "test", StateDir: "state", TokenFile: "token", RepositoryURL: url, GPUPCI: "0000:01:00.0"})
		if err := os.WriteFile(file, data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	write("http://192.168.1.2:8090")
	c, err := LoadConfig(file)
	if err != nil {
		t.Fatal(err)
	}
	if c.StartupSeconds != 180 || c.StopSeconds != 15 || c.MonitorSeconds != 5 || c.StateDir != filepath.Join(dir, "state") {
		t.Fatalf("unexpected defaults: %+v", c)
	}
	write("http://public.example.com")
	if _, err := LoadConfig(file); err == nil {
		t.Fatal("public cleartext repository accepted")
	}
}

func TestWindowsSoftwareCanUseLinuxContainerRuntime(t *testing.T) {
	entry := testEntry()
	entry.Definition.Platform = "Windows"
	if err := ValidateEntry(entry); err != nil {
		t.Fatal(err)
	}
}
