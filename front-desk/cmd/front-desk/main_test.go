package main

import (
	"encoding/json"
	"github.com/kkps-d/kumori-remote/front-desk/internal/server"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestBootstrapPrivateFileAndSingleUse(t *testing.T) {
	directory := t.TempDir()
	config := filepath.Join(directory, "config.json")
	password := filepath.Join(directory, "password")
	data, _ := json.Marshal(map[string]any{"public_origin": "http://127.0.0.1:8080", "development": true, "state_directory": "state"})
	if err := os.WriteFile(config, data, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(password, []byte("a-bootstrap-password\n"), 0644); err != nil {
		t.Fatal(err)
	}
	previous := os.Args
	defer func() { os.Args = previous }()
	os.Args = []string{"front-desk", "bootstrap-admin", "--config", config, "--username", "operator", "--password-file", password}
	if err := run(); err == nil {
		t.Fatal("public password file accepted")
	}
	if err := os.Chmod(password, 0600); err != nil {
		t.Fatal(err)
	}
	if err := run(); err != nil {
		t.Fatal(err)
	}
	if err := run(); err == nil {
		t.Fatal("bootstrap ran twice")
	}
}

func TestRemovedLocalViewerConfigurationExplainsMigration(t *testing.T) {
	config := filepath.Join(t.TempDir(), "config.json")
	if err := os.WriteFile(config, []byte(`{"local_viewer_origin":"http://127.0.0.1:5198"}`), 0600); err != nil {
		t.Fatal(err)
	}
	previous := os.Args
	defer func() { os.Args = previous }()
	os.Args = []string{"front-desk", "serve", "--config", config}
	if err := run(); err == nil || !strings.Contains(err.Error(), "remove obsolete local_viewer_origin") {
		t.Fatalf("missing migration guidance: %v", err)
	}
}

func TestPrivatePathsResolveBesideConfig(t *testing.T) {
	config := server.Config{StateDirectory: "state", UIDirectory: "ui", TURNSecretFile: "private/turn"}
	path := filepath.Join(t.TempDir(), "config.json")
	resolveConfigPaths(&config, path)
	if config.TURNSecretFile != filepath.Join(filepath.Dir(path), "private/turn") || config.StateDirectory != filepath.Join(filepath.Dir(path), "state") {
		t.Fatal(config)
	}
	absolute := config.TURNSecretFile
	resolveConfigPaths(&config, "/another/config.json")
	if config.TURNSecretFile != absolute {
		t.Fatal("absolute secret changed")
	}
}
