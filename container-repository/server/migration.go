package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"os"

	"go.yaml.in/yaml/v3"
)

func mappedRuntime(mapping map[string]string, key, host string) (string, error) {
	reference := mapping[key]
	if host == "" || protocol.ValidateImage(reference, host) != nil {
		return "", fmt.Errorf("missing, ambiguous or untrusted digest mapping for %s", key)
	}
	return reference, nil
}

// Copy-only validation avoids service startup and storage recovery side effects.
func migrateCatalog(input []byte, mapping map[string]string, host string) ([]byte, error) {
	var catalog []Software
	if err := yaml.Unmarshal(input, &catalog); err != nil {
		return nil, err
	}
	validator, err := compileSchema()
	if err != nil {
		return nil, err
	}
	seen := map[string]bool{}
	for i := range catalog {
		software := &catalog[i]
		if !validIdentifier(software.SoftwareID) || seen[software.SoftwareID] {
			return nil, fmt.Errorf("invalid or duplicate software identity")
		}
		seen[software.SoftwareID] = true
		versions := map[string]bool{}
		for j := range software.Versions {
			definition := &software.Versions[j].Definition
			reference, err := mappedRuntime(mapping, definition.SoftwareID+"@"+definition.SoftwareVersion, host)
			if err != nil {
				return nil, err
			}
			definition.ContainerImage = reference
			data, err := json.Marshal(definition)
			if err != nil {
				return nil, err
			}
			if _, err := parseDefinition(data, validator); err != nil {
				return nil, err
			}
			if definition.SoftwareID != software.SoftwareID || versions[definition.SoftwareVersion] {
				return nil, fmt.Errorf("inconsistent software version")
			}
			versions[definition.SoftwareVersion] = true
		}
		if len(versions) == 0 || software.ActiveVersion != "" && !versions[software.ActiveVersion] {
			return nil, fmt.Errorf("invalid active version")
		}
	}
	return yaml.Marshal(catalog)
}
func migrateNodeState(input []byte, mapping map[string]string, host string) ([]byte, error) {
	var state map[string]any
	decoder := json.NewDecoder(bytes.NewReader(input))
	decoder.UseNumber()
	if err := decoder.Decode(&state); err != nil {
		return nil, err
	}
	workloads, ok := state["workloads"].(map[string]any)
	if !ok {
		return nil, fmt.Errorf("missing workloads")
	}
	for _, raw := range workloads {
		workload, ok := raw.(map[string]any)
		if !ok {
			return nil, fmt.Errorf("invalid workload")
		}
		if workload["state"] != "stopped" && workload["state"] != "failed" {
			return nil, fmt.Errorf("drain workloads through Stop before cutover")
		}
		entry, ok := workload["catalogEntry"].(map[string]any)
		if !ok {
			return nil, fmt.Errorf("missing workload catalog entry")
		}
		definition, ok := entry["definition"].(map[string]any)
		if !ok {
			return nil, fmt.Errorf("missing workload definition")
		}
		id, _ := definition["software_id"].(string)
		version, _ := definition["software_version"].(string)
		reference, err := mappedRuntime(mapping, id+"@"+version, host)
		if err != nil {
			return nil, err
		}
		definition["container_image"] = reference
	}
	return json.MarshalIndent(state, "", "  ")
}
func migrationCommand(args []string) error {
	if len(args) != 5 {
		return fmt.Errorf("usage: repository <migrate-catalog|migrate-node-state> INPUT MAPPING.json NEW_OUTPUT TRUSTED_HOST")
	}
	input, err := os.ReadFile(args[1])
	if err != nil {
		return err
	}
	mappingData, err := os.ReadFile(args[2])
	if err != nil {
		return err
	}
	var mapping map[string]string
	if err := json.Unmarshal(mappingData, &mapping); err != nil {
		return err
	}
	var output []byte
	switch args[0] {
	case "migrate-catalog":
		output, err = migrateCatalog(input, mapping, args[4])
	case "migrate-node-state":
		output, err = migrateNodeState(input, mapping, args[4])
	default:
		return fmt.Errorf("unknown migration command")
	}
	if err != nil {
		return err
	}
	file, err := os.OpenFile(args[3], os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	if _, err = file.Write(output); err != nil {
		file.Close()
		os.Remove(args[3])
		return err
	}
	return file.Close()
}
