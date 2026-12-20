package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"go.yaml.in/yaml/v3"
)

func TestIsolatedCatalogCutoverAndRollback(t *testing.T) {
	definition := exampleDefinition()
	digest := definition.ContainerImage
	definition.ContainerImage = "kumori/example:dev"
	catalog := []Software{{SoftwareID: definition.SoftwareID, ActiveVersion: definition.SoftwareVersion, Versions: []Version{{Definition: definition, Published: true}}}}
	input, _ := yaml.Marshal(catalog)
	key := definition.SoftwareID + "@" + definition.SoftwareVersion
	mapping := map[string]string{key: digest}
	output, err := migrateCatalog(input, mapping, "registry.example.test")
	if err != nil {
		t.Fatal(err)
	}
	var migrated []Software
	_ = yaml.Unmarshal(output, &migrated)
	migrated[0].Versions[0].Definition.ContainerImage = definition.ContainerImage
	if !reflect.DeepEqual(catalog, migrated) {
		t.Fatal("migration changed publication or installation state")
	}
	for _, bad := range []map[string]string{{}, {key: "kumori/example:dev"}, {key: "evil.test/runtime@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}} {
		if _, err := migrateCatalog(input, bad, "registry.example.test"); err == nil {
			t.Fatal("unsafe mapping accepted")
		}
	}
	directory := t.TempDir()
	source := filepath.Join(directory, "catalog.yaml")
	mappingFile := filepath.Join(directory, "mapping.json")
	destination := filepath.Join(directory, "migrated.yaml")
	_ = os.WriteFile(source, input, 0600)
	data, _ := json.Marshal(mapping)
	_ = os.WriteFile(mappingFile, data, 0600)
	args := []string{"migrate-catalog", source, mappingFile, destination, "registry.example.test"}
	if err := migrationCommand(args); err != nil {
		t.Fatal(err)
	}
	if err := migrationCommand(args); err == nil {
		t.Fatal("overwrote migration output")
	}
	preserved, _ := os.ReadFile(source)
	if string(preserved) != string(input) {
		t.Fatal("source changed")
	}
	// Rollback is the untouched source, independent of the validated new copy.
}
func TestNodeStateMigrationRequiresDrainedWorkloads(t *testing.T) {
	definition := exampleDefinition()
	digest := definition.ContainerImage
	definition.ContainerImage = "kumori/example:dev"
	state := map[string]any{"stateId": "keep-identity", "users": map[string]any{"alice": "keep-player"}, "workloads": map[string]any{"work": map[string]any{"state": "running", "catalogEntry": map[string]any{"definition": definition}}}}
	mapping := map[string]string{definition.SoftwareID + "@" + definition.SoftwareVersion: digest}
	input, _ := json.Marshal(state)
	if _, err := migrateNodeState(input, mapping, "registry.example.test"); err == nil {
		t.Fatal("active state migrated")
	}
	workload := state["workloads"].(map[string]any)["work"].(map[string]any)
	workload["state"] = "stopped"
	input, _ = json.Marshal(state)
	output, err := migrateNodeState(input, mapping, "registry.example.test")
	if err != nil {
		t.Fatal(err)
	}
	var restored map[string]any
	_ = json.Unmarshal(output, &restored)
	if restored["stateId"] != "keep-identity" || restored["users"].(map[string]any)["alice"] != "keep-player" {
		t.Fatal("identity changed")
	}
}

func TestPublisherRejectsLocalAndMalformedImages(t *testing.T) {
	validator, err := compileSchema()
	if err != nil {
		t.Fatal(err)
	}
	for _, image := range []string{"kumori/example:dev", "registry.example.test/kumori/example:latest", "registry/game@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "registry.example.test:99999/game@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"} {
		definition := exampleDefinition()
		definition.ContainerImage = image
		data, _ := json.Marshal(definition)
		if _, err := parseDefinition(data, validator); err == nil {
			t.Fatalf("accepted image %q", image)
		}
	}
}
