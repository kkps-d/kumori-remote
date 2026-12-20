package main

import (
	"bytes"
	"encoding/json"
	"image"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"

	"go.yaml.in/yaml/v3"
)

func exampleDefinition() Definition {
	return Definition{
		SoftwareID: "example-game", SoftwareVersion: "first", SoftwareName: "Example Game",
		Description: "Synthetic test installation", SoftwarePlatform: "Windows", ExecutionEnvironment: "Linux with Wine",
		ContainerImage: "registry.example.test/kumori/example@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
		Mounts:         []Mount{{Purpose: "software", ContainerPath: "/opt/game"}, {Purpose: "player", ContainerPath: "/home/player/profile"}},
		LaunchProfile:  LaunchProfile{WidthPx: 1280, HeightPx: 720, FramesPerSecond: 60, Arguments: []string{}, Environment: map[string]string{}},
	}
}

func testStore(t *testing.T) *Store {
	t.Helper()
	store, err := openStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.workers.Wait() })
	return store
}

func stage(t *testing.T, store *Store, name string) string {
	t.Helper()
	directory := filepath.Join(store.root, "staging", name)
	if err := os.MkdirAll(filepath.Join(directory, "bin"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(directory, "bin/game.exe"), []byte("synthetic game"), 0o644); err != nil {
		t.Fatal(err)
	}
	return directory
}

func publishExample(t *testing.T, store *Store) {
	t.Helper()
	if err := store.update(exampleDefinition(), true); err != nil {
		t.Fatal(err)
	}
	stage(t, store, "installation")
	if _, err := store.startOperation("example-game", "first", "installation"); err != nil {
		t.Fatal(err)
	}
	store.workers.Wait()
	operations := store.operationList()
	if operations[0].Status != "succeeded" {
		t.Fatalf("publication failed: %+v", operations[0])
	}
}

func TestSchemaAndYAMLRoundTrip(t *testing.T) {
	validator, err := compileSchema()
	if err != nil {
		t.Fatal(err)
	}
	definition := exampleDefinition()
	encoded, _ := yaml.Marshal(definition)
	parsed, err := parseDefinition(encoded, validator)
	if err != nil || parsed.SoftwareName != definition.SoftwareName {
		t.Fatalf("YAML parse: %v", err)
	}
	jsonData, _ := json.Marshal(parsed)
	if _, err := parseDefinition(jsonData, validator); err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		name   string
		change func(*Definition)
	}{
		{"dot ID", func(d *Definition) { d.SoftwareID = ".." }},
		{"relative mount", func(d *Definition) { d.Mounts[0].ContainerPath = "../outside" }},
		{"overlapping mounts", func(d *Definition) { d.Mounts[1].ContainerPath = "/opt/game/saves" }},
		{"duplicate purpose", func(d *Definition) { d.Mounts[1].Purpose = "software" }},
		{"negative estimate", func(d *Definition) { d.ResourceEstimates.MemoryGiB = -1 }},
		{"invalid resolution", func(d *Definition) { d.LaunchProfile.WidthPx = 0 }},
		{"unsafe cover", func(d *Definition) { d.CoverImage = "javascript:alert(1)" }},
		{"unsafe alternate", func(d *Definition) { d.AlternateImage = "javascript:alert(1)" }},
		{"insecure alternate", func(d *Definition) { d.AlternateImage = "http://example.test/art.webp" }},
		{"relative alternate", func(d *Definition) { d.AlternateImage = "art.webp" }},
	} {
		t.Run(test.name, func(t *testing.T) {
			definition := exampleDefinition()
			test.change(&definition)
			data, _ := json.Marshal(definition)
			if _, err := parseDefinition(data, validator); err == nil {
				t.Fatal("invalid definition accepted")
			}
		})
	}
	for _, suffix := range []string{"\nrequired_files: [game.exe]\n", "\nfile_checksums: {}\n", "\nunknown_field: true\n", "\n---\nsoftware_id: second\n"} {
		if _, err := parseDefinition(append(encoded, []byte(suffix)...), validator); err == nil {
			t.Fatal("unknown or extra document accepted")
		}
	}
}

func TestDistributedCyberpunkDefinition(t *testing.T) {
	validator, err := compileSchema()
	if err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile("../images/cyberpunk2077/software.yaml")
	if err != nil {
		t.Fatal(err)
	}
	definition, err := parseDefinition(data, validator)
	if err != nil {
		t.Fatal(err)
	}
	if definition.SoftwareID != "cyberpunk2077" || definition.ContainerImage != "registry.example.test/kumori/cyberpunk2077@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" {
		t.Fatal("distributed definition does not identify the migrated runtime")
	}
}

func TestDistributedHoloCureDefinition(t *testing.T) {
	validator, err := compileSchema()
	if err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile("../images/holocure/software.yaml")
	if err != nil {
		t.Fatal(err)
	}
	definition, err := parseDefinition(data, validator)
	if err != nil {
		t.Fatal(err)
	}
	if definition.SoftwareID != "holocure" || definition.ContainerImage != "registry.example.test/kumori/holocure@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" {
		t.Fatal("distributed HoloCure definition does not identify the external installation")
	}
}

func TestPublicationVersionsAndPersistence(t *testing.T) {
	store := testStore(t)
	publishExample(t, store)
	if _, err := os.Stat(filepath.Join(store.root, "staging/installation")); !os.IsNotExist(err) {
		t.Fatal("publication did not consume staging")
	}
	if err := store.activate("example-game", "first"); err != nil {
		t.Fatal(err)
	}
	definition := exampleDefinition()
	definition.Description = "Edited without creating a version"
	if err := store.update(definition, false); err != nil {
		t.Fatal(err)
	}
	if len(store.list()[0].Versions) != 1 {
		t.Fatal("editing created a version")
	}
	definition.SoftwareVersion = "second"
	if err := store.update(definition, true); err != nil {
		t.Fatal(err)
	}
	if err := store.activate("example-game", "second"); errorStatus(err) != 409 {
		t.Fatalf("unpublished version activated: %v", err)
	}
	reopened, err := openStore(store.root)
	if err != nil {
		t.Fatal(err)
	}
	software := reopened.list()[0]
	if software.ActiveVersion != "first" || len(software.Versions) != 2 {
		t.Fatalf("state not retained: %+v", software)
	}
	if software.Versions[0].Definition.Description != "Edited without creating a version" || software.Versions[1].Published {
		t.Fatal("version metadata/payload was not kept separate")
	}
	stage(t, store, "replacement")
	if _, err := store.startOperation("example-game", "first", "replacement"); errorStatus(err) != 409 {
		t.Fatalf("overwrite accepted: %v", err)
	}
	if err := store.remove("example-game", "first", true); err != nil {
		t.Fatal(err)
	}
	if len(store.list()[0].Versions) != 2 || store.list()[0].Versions[0].Published {
		t.Fatal("installation removal deleted metadata")
	}
}

func TestConfinementAndPublicationFailures(t *testing.T) {
	store := testStore(t)
	if err := store.update(exampleDefinition(), true); err != nil {
		t.Fatal(err)
	}
	directory := stage(t, store, "unsafe")
	outside := filepath.Join(t.TempDir(), "secret")
	if err := os.WriteFile(outside, []byte("outside"), 0o600); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(directory, "escape")
	if err := os.Symlink(outside, link); err != nil {
		t.Fatal(err)
	}
	if _, err := store.startOperation("example-game", "first", "unsafe"); err != nil {
		t.Fatal(err)
	}
	store.workers.Wait()
	if store.operationList()[0].Status != "failed" || store.list()[0].Versions[0].Published {
		t.Fatal("escaping link published")
	}
	if _, err := os.Stat(directory); err != nil {
		t.Fatal("failed source was removed")
	}
	for _, target := range []string{outside, "../../../outside"} {
		_ = os.Remove(link)
		if err := os.Symlink(target, link); err != nil {
			t.Fatal(err)
		}
		if err := checkInstallationPaths(directory, func() error { return nil }); err == nil {
			t.Fatal("escaping symlink accepted")
		}
	}
	_ = os.Remove(link)
	if err := os.Symlink("bin/game.exe", filepath.Join(directory, "game-link")); err != nil {
		t.Fatal(err)
	}
	if err := checkInstallationPaths(directory, func() error { return nil }); err != nil {
		t.Fatalf("internal link rejected: %v", err)
	}
	if _, err := store.startOperation("example-game", "first", "../outside"); errorStatus(err) != 400 {
		t.Fatalf("escaping directory accepted: %v", err)
	}
	if err := syscall.Mkfifo(filepath.Join(directory, "pipe"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := checkInstallationPaths(directory, func() error { return nil }); err == nil {
		t.Fatal("special file accepted")
	}
}

func TestPublicationDoesNotAssessGameCompleteness(t *testing.T) {
	store := testStore(t)
	if err := store.update(exampleDefinition(), true); err != nil {
		t.Fatal(err)
	}
	directory := filepath.Join(store.root, "staging", "empty")
	if err := os.Mkdir(directory, 0o755); err != nil {
		t.Fatal(err)
	}
	if _, err := store.startOperation("example-game", "first", "empty"); err != nil {
		t.Fatal(err)
	}
	store.workers.Wait()
	if store.operationList()[0].Status != "succeeded" {
		t.Fatal("empty installation rejected")
	}
	if err := store.activate("example-game", "first"); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(filepath.Join(store.installationPath("example-game", "first"), publicationRecordName))
	if err != nil {
		t.Fatal(err)
	}
	var record map[string]any
	if err := json.Unmarshal(data, &record); err != nil || len(record) != 2 {
		t.Fatalf("expected identity-only record: %s (%v)", data, err)
	}
	if store.list()[0].Versions[0].Status != "published" {
		t.Fatal("incorrect publication status")
	}
}

func TestLegacyCatalogAndManifestMigration(t *testing.T) {
	store := testStore(t)
	publishExample(t, store)
	if err := store.activate("example-game", "first"); err != nil {
		t.Fatal(err)
	}
	encoded, _ := json.Marshal(store.software)
	var legacy []map[string]any
	if err := json.Unmarshal(encoded, &legacy); err != nil {
		t.Fatal(err)
	}
	definition := legacy[0]["versions"].([]any)[0].(map[string]any)["definition"].(map[string]any)
	definition["required_files"] = []string{"missing.exe"}
	definition["file_checksums"] = map[string]string{"missing.exe": "obsolete"}
	data, err := yaml.Marshal(legacy)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(store.catalogPath(), data, 0o600); err != nil {
		t.Fatal(err)
	}
	marker := filepath.Join(store.installationPath("example-game", "first"), publicationRecordName)
	if err := os.WriteFile(marker, []byte(`{"software_id":"example-game","software_version":"first","files":{"bin/game.exe":"obsolete"}}`), 0o644); err != nil {
		t.Fatal(err)
	}
	reopened, err := openStore(store.root)
	if err != nil {
		t.Fatal(err)
	}
	software := reopened.list()[0]
	if software.ActiveVersion != "first" || len(software.Versions) != 1 || software.Versions[0].Status != "published" {
		t.Fatal("migration changed versions or activation")
	}
	data, _ = os.ReadFile(store.catalogPath())
	if bytes.Contains(data, []byte("required_files")) || bytes.Contains(data, []byte("file_checksums")) {
		t.Fatal("retired metadata retained")
	}
	data, _ = os.ReadFile(marker)
	if bytes.Contains(data, []byte(`"files"`)) {
		t.Fatal("legacy manifest not compacted")
	}
	payload, err := os.ReadFile(filepath.Join(store.installationPath("example-game", "first"), "bin/game.exe"))
	if err != nil || string(payload) != "synthetic game" {
		t.Fatal("migration changed payload")
	}
}

func TestRestartReconcilesInterruptedPublication(t *testing.T) {
	store := testStore(t)
	publishExample(t, store)
	store.mu.Lock()
	store.software[0].Versions[0].Published = false
	if err := store.saveCatalog(); err != nil {
		t.Fatal(err)
	}
	store.mu.Unlock()
	operation := Operation{ID: randomID(), SoftwareID: "example-game", SoftwareVersion: "first", StagingName: "installation", Status: "running", StartedAt: time.Now()}
	if err := store.saveOperation(operation); err != nil {
		t.Fatal(err)
	}
	other := operation
	other.ID = randomID()
	other.StagingName = "unfinished"
	stage(t, store, "unfinished")
	if err := store.saveOperation(other); err != nil {
		t.Fatal(err)
	}
	reopened, err := openStore(store.root)
	if err != nil {
		t.Fatal(err)
	}
	if !reopened.list()[0].Versions[0].Published {
		t.Fatal("renamed installation not recovered")
	}
	for _, operation := range reopened.operationList() {
		if operation.Status == "running" {
			t.Fatal("orphaned operation still running")
		}
	}
	if _, err := os.Stat(filepath.Join(store.root, "staging/unfinished/bin/game.exe")); err != nil {
		t.Fatal("interrupted staging was lost")
	}
	// A terminal job record can outlive a failed catalog write after the move.
	reopened.mu.Lock()
	reopened.software[0].Versions[0].Published = false
	if err := reopened.saveCatalog(); err != nil {
		t.Fatal(err)
	}
	reopened.mu.Unlock()
	operation.Status = "failed"
	if err := reopened.saveOperation(operation); err != nil {
		t.Fatal(err)
	}
	recovered, err := openStore(store.root)
	if err != nil {
		t.Fatal(err)
	}
	if !recovered.list()[0].Versions[0].Published {
		t.Fatal("completed move with a terminal operation was not recovered")
	}
}

func TestDeletionNeverTouchesOtherStorage(t *testing.T) {
	store := testStore(t)
	publishExample(t, store)
	playerData := filepath.Join(store.root, "player-data")
	if err := os.WriteFile(playerData, []byte("saves"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := store.remove("example-game", "", false); err != nil {
		t.Fatal(err)
	}
	if len(store.list()) != 0 {
		t.Fatal("software record retained")
	}
	if _, err := os.Stat(playerData); err != nil {
		t.Fatal("player data deleted")
	}
}

type authenticatedClient struct {
	handler http.Handler
	cookie  *http.Cookie
	csrf    string
}

func (c authenticatedClient) request(method, route string, data []byte, csrf bool) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, route, bytes.NewReader(data))
	if c.cookie != nil {
		r.AddCookie(c.cookie)
	}
	if csrf {
		r.Header.Set("X-CSRF-Token", c.csrf)
	}
	w := httptest.NewRecorder()
	c.handler.ServeHTTP(w, r)
	return w
}

func testApp(t *testing.T) (*Store, *App, authenticatedClient) {
	t.Helper()
	store := testStore(t)
	app := newApp(store, Config{AdminPassword: "admin-test-password", CatalogToken: "catalog-test-token", NFSHost: "192.0.2.1", NFSPort: "2049", NFSExport: "/", LANSubnet: "192.0.2.0/24", UIPath: t.TempDir()})
	client := authenticatedClient{handler: app.handler()}
	response := client.request("POST", "/api/v1/login", []byte(`{"password":"admin-test-password"}`), false)
	if response.Code != 200 {
		t.Fatalf("login: %d %s", response.Code, response.Body.String())
	}
	client.cookie = response.Result().Cookies()[0]
	var body map[string]string
	_ = json.Unmarshal(response.Body.Bytes(), &body)
	client.csrf = body["csrf_token"]
	return store, app, client
}

func TestHTTPAuthenticationAndCSRF(t *testing.T) {
	_, app, client := testApp(t)
	anonymous := authenticatedClient{handler: app.handler()}
	if code := anonymous.request("GET", "/api/v1/software", nil, false).Code; code != 401 {
		t.Fatalf("anonymous access: %d", code)
	}
	data, _ := json.Marshal(exampleDefinition())
	if code := client.request("POST", "/api/v1/software", data, false).Code; code != 403 {
		t.Fatalf("missing CSRF: %d", code)
	}
	r := httptest.NewRequest("POST", "/api/v1/software", bytes.NewReader(data))
	r.AddCookie(client.cookie)
	r.Header.Set("X-CSRF-Token", client.csrf)
	r.Header.Set("Origin", "http://other.example")
	w := httptest.NewRecorder()
	client.handler.ServeHTTP(w, r)
	if w.Code != 403 {
		t.Fatal("cross-origin mutation accepted")
	}
	if response := client.request("POST", "/api/v1/software", data, true); response.Code != 201 {
		t.Fatalf("create: %d %s", response.Code, response.Body.String())
	}
	for _, route := range []string{"/api/v1/catalog", "/api/v1/software"} {
		r := httptest.NewRequest("GET", route, nil)
		r.Header.Set("Authorization", "Bearer catalog-test-token")
		w := httptest.NewRecorder()
		client.handler.ServeHTTP(w, r)
		want := 200
		if route != "/api/v1/catalog" {
			want = 401
		}
		if w.Code != want {
			t.Fatalf("read-only token %s: %d", route, w.Code)
		}
	}
	if response := client.request("POST", "/api/v1/logout", nil, true); response.Code != 200 {
		t.Fatal("logout failed")
	}
	if response := client.request("GET", "/api/v1/software", nil, false); response.Code != 401 {
		t.Fatal("logged-out cookie accepted")
	}
}

func TestHTTPVersionsCatalogAndMissingStorage(t *testing.T) {
	store, _, client := testApp(t)
	publishExample(t, store)
	if err := store.activate("example-game", "first"); err != nil {
		t.Fatal(err)
	}
	response := client.request("GET", "/api/v1/catalog", nil, false)
	if !strings.Contains(response.Body.String(), `"export_path":"/example-game/first"`) {
		t.Fatalf("mount information missing: %s", response.Body.String())
	}
	response = client.request("POST", "/api/v1/software/example-game/versions", []byte(`{"source_version":"first","software_version":"premium-test"}`), true)
	if response.Code != 201 {
		t.Fatalf("new version: %s", response.Body.String())
	}
	response = client.request("GET", "/api/v1/software/example-game/versions/first/yaml", nil, false)
	if response.Code != 200 {
		t.Fatal("YAML export failed")
	}
	if _, err := parseDefinition(response.Body.Bytes(), store.validator); err != nil {
		t.Fatal(err)
	}
	if err := os.RemoveAll(store.installationPath("example-game", "first")); err != nil {
		t.Fatal(err)
	}
	response = client.request("GET", "/api/v1/catalog", nil, false)
	if strings.TrimSpace(response.Body.String()) != "[]" {
		t.Fatal("missing installation advertised as launchable")
	}
	if store.list()[0].Versions[0].Status != "missing-installation" {
		t.Fatal("missing state not reported")
	}
	if _, err := store.startOperation("example-game", "first", "missing"); errorStatus(err) != 400 {
		t.Fatal("missing staging accepted")
	}
}

func TestBusyMutationsAndStorageEndpoint(t *testing.T) {
	store, _, client := testApp(t)
	if err := store.update(exampleDefinition(), true); err != nil {
		t.Fatal(err)
	}
	store.mu.Lock()
	store.busy = true
	store.mu.Unlock()
	if err := store.remove("example-game", "", false); errorStatus(err) != 409 {
		t.Fatal("delete raced filesystem operation")
	}
	if err := store.update(exampleDefinition(), false); errorStatus(err) != 409 {
		t.Fatal("edit raced publication")
	}
	response := client.request("GET", "/api/v1/storage", nil, false)
	if response.Code != 200 {
		t.Fatal(response.Body.String())
	}
	body, _ := io.ReadAll(response.Result().Body)
	if !strings.Contains(string(body), "available_bytes") {
		t.Fatal("storage capacity missing")
	}
}

func TestStorageOwnershipAndArtwork(t *testing.T) {
	directory := t.TempDir()
	lock, err := lockStorage(directory)
	if err != nil {
		t.Fatal(err)
	}
	if second, err := lockStorage(directory); err == nil {
		second.Close()
		t.Fatal("two service instances own the same storage")
	}
	lock.Close()
	second, err := lockStorage(directory)
	if err != nil {
		t.Fatal(err)
	}
	second.Close()
	_, _, client := testApp(t)
	response := client.request("POST", "/api/v1/artwork", []byte("not an image"), true)
	if response.Code != 400 {
		t.Fatal("invalid artwork accepted")
	}
}

func TestArtworkUploadAndMetadata(t *testing.T) {
	store, app, client := testApp(t)
	publishExample(t, store)
	data, err := os.ReadFile("testdata/artwork.webp")
	if err != nil {
		t.Fatal(err)
	}
	uploaded := client.request("POST", "/api/v1/artwork", data, true)
	if uploaded.Code != 201 {
		t.Fatalf("WebP upload: %s", uploaded.Body.String())
	}
	var artwork struct {
		URL string `json:"artwork_url"`
	}
	if err := json.Unmarshal(uploaded.Body.Bytes(), &artwork); err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(artwork.URL, "/api/v1/artwork/") || !strings.HasSuffix(artwork.URL, ".webp") {
		t.Fatalf("invalid artwork URL: %s", artwork.URL)
	}
	request := httptest.NewRequest("GET", artwork.URL, nil)
	request.Header.Set("Authorization", "Bearer catalog-test-token")
	served := httptest.NewRecorder()
	app.handler().ServeHTTP(served, request)
	if served.Code != 200 || served.Header().Get("Content-Type") != "image/webp" || !bytes.Equal(served.Body.Bytes(), data) {
		t.Fatal("uploaded WebP was not served intact")
	}
	decoded, _, err := image.Decode(bytes.NewReader(served.Body.Bytes()))
	if err != nil {
		t.Fatal(err)
	}
	_, _, _, alpha := decoded.At(7, 7).RGBA()
	if alpha != 0 {
		t.Fatal("artwork transparency lost")
	}
	definition := exampleDefinition()
	definition.CoverImage = "https://example.test/cover.webp"
	definition.AlternateImage = artwork.URL
	encoded, _ := json.Marshal(definition)
	response := client.request("PUT", "/api/v1/software/example-game/versions/first", encoded, true)
	if response.Code != 200 {
		t.Fatal(response.Body.String())
	}
	if err := store.activate("example-game", "first"); err != nil {
		t.Fatal(err)
	}
	exported := client.request("GET", "/api/v1/software/example-game/versions/first/yaml", nil, false)
	parsed, err := parseDefinition(exported.Body.Bytes(), store.validator)
	if exported.Code != 200 || err != nil || parsed.AlternateImage != artwork.URL {
		t.Fatalf("artwork YAML round trip: %v", err)
	}
	reopened, err := openStore(store.root)
	if err != nil {
		t.Fatal(err)
	}
	software := reopened.list()[0]
	if len(software.Versions) != 1 || software.ActiveVersion != "first" || software.Versions[0].Definition.AlternateImage != artwork.URL {
		t.Fatal("artwork changed version or was not retained")
	}
	catalog := client.request("GET", "/api/v1/catalog", nil, false)
	if !strings.Contains(catalog.Body.String(), artwork.URL) {
		t.Fatal("catalog omitted alternate artwork")
	}
	definition.AlternateImage = ""
	encoded, _ = json.Marshal(definition)
	if response := client.request("PUT", "/api/v1/software/example-game/versions/first", encoded, true); response.Code != 200 {
		t.Fatal("cannot remove alternate artwork")
	}
}

func TestAlternateArtworkIsOptional(t *testing.T) {
	store := testStore(t)
	encoded, _ := json.Marshal(exampleDefinition())
	var legacy map[string]any
	if err := json.Unmarshal(encoded, &legacy); err != nil {
		t.Fatal(err)
	}
	delete(legacy, "alternate_image")
	encoded, _ = json.Marshal(legacy)
	definition, err := parseDefinition(encoded, store.validator)
	if err != nil || definition.AlternateImage != "" {
		t.Fatalf("old definition no longer imports: %v", err)
	}
}
