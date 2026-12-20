package agent

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
)

func TestObservationCatalogRetentionAndCachedResources(t *testing.T) {
	m, _, _ := testManager(t)
	ctx := context.Background()
	entries, err := m.ListCatalog(ctx)
	if err != nil {
		t.Fatal(err)
	}
	first := m.Observation()
	if !first.CatalogStatus.Available || first.CatalogStatus.Revision == "" || len(first.Catalog) != 1 {
		t.Fatal(first)
	}
	entries[0].Definition.Name = "mutated caller copy"
	if m.Observation().Catalog[0].SoftwareName == "mutated caller copy" {
		t.Fatal("catalog cache aliased caller")
	}
	m.catalog = fakeCatalog{err: errors.New("private-token /secret/path")}
	if _, err := m.ListCatalog(ctx); err == nil {
		t.Fatal("expected refresh error")
	}
	failed := m.Observation()
	if failed.CatalogStatus.Available || failed.CatalogStatus.Revision != first.CatalogStatus.Revision || len(failed.Catalog) != 1 || !failed.CatalogStatus.ObservedAt.Equal(*first.CatalogStatus.ObservedAt) {
		t.Fatal("failed refresh erased or refreshed retained catalog", failed)
	}
	data, _ := json.Marshal(failed)
	if strings.Contains(string(data), "private-token") {
		t.Fatal("wire catalog leaked adapter error")
	}
	observed := time.Now().UTC().Add(-time.Minute)
	m.mu.Lock()
	m.report = Report{Observed: observed, CPUCores: 4, SampleIntervalSeconds: 5}
	m.catalogStatus.ObservedAt = &observed
	m.catalogStatus.Available = true
	m.mu.Unlock()
	for i := 0; i < 3; i++ {
		o := m.Observation()
		if o.Report == nil || !o.Report.ObservedAt.Equal(observed) {
			t.Fatal("report collection or timestamp changed")
		}
	}
	old := time.Now().UTC().Add(-protocol.CatalogMaxAge - time.Second)
	m.mu.Lock()
	m.catalogStatus.ObservedAt = &old
	m.mu.Unlock()
	if m.Observation().CatalogStatus.Available {
		t.Fatal("expired catalog advertised available")
	}
}

func TestUpstreamConfigurationValidation(t *testing.T) {
	directory := t.TempDir()
	path := filepath.Join(directory, "node.json")
	base := map[string]any{"registry_host": "registry.example.test", "registry_credentials_file": "registry.json", "node_id": "node", "state_directory": "state", "repository_url": "http://127.0.0.1:8090", "catalog_token_file": "catalog-token", "gpu_pci": "0000:01:00.0"}
	cases := []struct {
		url, id, file string
		valid         bool
	}{
		{"wss://front.example/api/v1/authority/connect", "front", "token", true},
		{"ws://127.0.0.1:8080/api/v1/authority/connect", "front", "token", true},
		{"ws://[::1]:8080/api/v1/authority/connect", "front", "token", true},
		{"ws://localhost:8080/api/v1/authority/connect", "front", "token", false},
		{"ws://192.168.0.2/api/v1/authority/connect", "front", "token", false},
		{"wss://secret@front.example/api/v1/authority/connect", "front", "token", false},
		{"wss://front.example/api/v1/authority/connect?token=secret", "front", "token", false},
		{"wss://front.example/api/v1/authority/connect?", "front", "token", false},
		{"wss://front.example/wrong", "front", "token", false},
		{"wss://front.example/api/v1/authority/connect", "", "token", false},
		{"wss://front.example/api/v1/authority/connect", "front", "", false},
	}
	for _, test := range cases {
		base["upstream"] = map[string]string{"url": test.url, "front_desk_id": test.id, "credential_file": test.file}
		data, _ := json.Marshal(base)
		if err := os.WriteFile(path, data, 0600); err != nil {
			t.Fatal(err)
		}
		config, err := LoadConfig(path)
		if (err == nil) != test.valid {
			t.Fatalf("%s: %v", test.url, err)
		}
		if test.valid && config.Upstream.CredentialFile != filepath.Join(directory, "token") {
			t.Fatal("credential path was not resolved relative to configuration")
		}
	}
	delete(base, "upstream")
	data, _ := json.Marshal(base)
	_ = os.WriteFile(path, data, 0600)
	config, err := LoadConfig(path)
	if err != nil || config.Upstream != nil {
		t.Fatal("local-only configuration changed", err)
	}
}

func BenchmarkObservationHistory(b *testing.B) {
	m := &Manager{config: Config{ReconcileSeconds: 1}, state: State{Users: map[string]User{}, Workloads: map[string]Workload{}}, observed: time.Now()}
	for i := 0; i < 1000; i++ {
		id := fmt.Sprintf("work-%d", i)
		m.state.Workloads[id] = Workload{ID: id, UserID: "alice", Entry: testEntry(), State: "stopped", Created: time.Now(), Diagnostic: strings.Repeat("diagnostic ", 100)}
	}
	b.Run("legacy_snapshot_freeze", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			m.Snapshot()
		}
	})
	b.Run("direct_wire_projection", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			m.Observation()
		}
	})
}
