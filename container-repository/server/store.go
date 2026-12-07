package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"

	"github.com/santhosh-tekuri/jsonschema/v6"
	"go.yaml.in/yaml/v3"
)

const publicationRecordName = ".kumori-installation.json"

type Store struct {
	mu         sync.Mutex
	root       string
	validator  *jsonschema.Schema
	software   []Software
	operations []Operation
	busy       bool
	workers    sync.WaitGroup
}

func openStore(root string) (*Store, error) {
	validator, err := compileSchema()
	if err != nil {
		return nil, err
	}
	root, err = filepath.Abs(root)
	if err != nil {
		return nil, err
	}
	for _, directory := range []string{"state", "state/operations", "state/artwork", "staging", "software"} {
		if err := os.MkdirAll(filepath.Join(root, directory), 0o750); err != nil {
			return nil, err
		}
	}
	s := &Store{root: root, validator: validator, software: []Software{}, operations: []Operation{}}
	data, err := os.ReadFile(s.catalogPath())
	if err == nil {
		if err := yaml.Unmarshal(data, &s.software); err != nil {
			return nil, fmt.Errorf("load catalog: %w", err)
		}
		seen := map[string]bool{}
		for _, software := range s.software {
			if !validIdentifier(software.SoftwareID) || seen[software.SoftwareID] || len(software.Versions) == 0 {
				return nil, fmt.Errorf("invalid or duplicate stored software ID: %s", software.SoftwareID)
			}
			seen[software.SoftwareID] = true
			versions := map[string]bool{}
			for _, version := range software.Versions {
				encoded, err := json.Marshal(version.Definition)
				if err != nil {
					return nil, err
				}
				definition, err := parseDefinition(encoded, validator)
				if err != nil || definition.SoftwareID != software.SoftwareID || versions[definition.SoftwareVersion] {
					return nil, fmt.Errorf("invalid stored version for %s: %v", software.SoftwareID, err)
				}
				versions[definition.SoftwareVersion] = true
			}
			if software.ActiveVersion != "" && !versions[software.ActiveVersion] {
				return nil, fmt.Errorf("active version missing for %s", software.SoftwareID)
			}
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	for _, software := range s.software {
		for _, version := range software.Versions {
			if err := s.compactPublicationRecord(software.SoftwareID, version.Definition.SoftwareVersion); err != nil {
				return nil, err
			}
		}
	}
	entries, err := os.ReadDir(filepath.Join(root, "state/operations"))
	if err != nil {
		return nil, err
	}
	for _, entry := range entries {
		if filepath.Ext(entry.Name()) != ".json" {
			continue
		}
		data, err := os.ReadFile(filepath.Join(root, "state/operations", entry.Name()))
		if err != nil {
			return nil, err
		}
		var operation Operation
		if err := json.Unmarshal(data, &operation); err != nil {
			return nil, fmt.Errorf("load operation %s: %w", entry.Name(), err)
		}
		if !validIdentifier(operation.ID) || !validIdentifier(operation.SoftwareID) ||
			!validIdentifier(operation.SoftwareVersion) || !validIdentifier(operation.StagingName) {
			return nil, fmt.Errorf("invalid stored operation: %s", entry.Name())
		}
		if operation.Status == "running" {
			operation.Status = "interrupted"
			operation.Error = "Service stopped during this operation. Staging was retained; retry publication."
			operation.FinishedAt = time.Now().UTC()
			_, sourceError := os.Lstat(filepath.Join(root, "staging", operation.StagingName))
			if errors.Is(sourceError, os.ErrNotExist) && s.installationPublished(operation.SoftwareID, operation.SoftwareVersion) {
				softwareIndex, versionIndex := s.find(operation.SoftwareID, operation.SoftwareVersion)
				if versionIndex >= 0 {
					s.software[softwareIndex].Versions[versionIndex].Published = true
					operation.Error = "Publication reached its destination before shutdown; installation state recovered."
				}
			}
			if err := s.saveOperation(operation); err != nil {
				return nil, err
			}
		}
		s.operations = append(s.operations, operation)
	}
	// A move may have completed even if persisting the catalog or final job result failed.
	for i := range s.software {
		for j := range s.software[i].Versions {
			version := &s.software[i].Versions[j]
			if !version.Published && s.installationPublished(s.software[i].SoftwareID, version.Definition.SoftwareVersion) {
				version.Published = true
			}
		}
	}
	if err := s.saveCatalog(); err != nil {
		return nil, err
	}
	return s, nil
}

func randomID() string {
	var value [24]byte
	if _, err := rand.Read(value[:]); err != nil {
		panic(err)
	}
	return hex.EncodeToString(value[:])
}

func atomicWrite(name string, data []byte, mode os.FileMode) error {
	temporary, err := os.CreateTemp(filepath.Dir(name), ".pending-*")
	if err != nil {
		return err
	}
	defer os.Remove(temporary.Name())
	defer temporary.Close()
	if err := temporary.Chmod(mode); err != nil {
		return err
	}
	if _, err := temporary.Write(data); err != nil {
		return err
	}
	if err := temporary.Sync(); err != nil {
		return err
	}
	if err := temporary.Close(); err != nil {
		return err
	}
	if err := os.Rename(temporary.Name(), name); err != nil {
		return err
	}
	directory, err := os.Open(filepath.Dir(name))
	if err != nil {
		return err
	}
	defer directory.Close()
	return directory.Sync()
}

func (s *Store) catalogPath() string { return filepath.Join(s.root, "state/catalog.yaml") }

func (s *Store) saveCatalog() error {
	data, err := yaml.Marshal(s.software)
	if err != nil {
		return err
	}
	return atomicWrite(s.catalogPath(), data, 0o600)
}

func (s *Store) saveOperation(operation Operation) error {
	data, err := json.MarshalIndent(operation, "", "  ")
	if err != nil {
		return err
	}
	return atomicWrite(filepath.Join(s.root, "state/operations", operation.ID+".json"), data, 0o600)
}

func (s *Store) installationPath(id, version string) string {
	return filepath.Join(s.root, "software", id, version)
}

// Discard legacy per-file hashes without reading or changing any game payload.
func (s *Store) compactPublicationRecord(id, version string) error {
	installation, err := os.OpenRoot(s.installationPath(id, version))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	defer installation.Close()
	info, err := installation.Lstat(publicationRecordName)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return nil
	}
	data, err := installation.ReadFile(publicationRecordName)
	if err != nil {
		return err
	}
	var legacy map[string]json.RawMessage
	if json.Unmarshal(data, &legacy) != nil || legacy["files"] == nil {
		return nil
	}
	var record PublicationRecord
	if json.Unmarshal(data, &record) != nil || record.SoftwareID != id || record.SoftwareVersion != version {
		return nil
	}
	compact, err := json.MarshalIndent(record, "", "  ")
	if err != nil {
		return err
	}
	return atomicWrite(filepath.Join(s.installationPath(id, version), publicationRecordName), compact, 0o644)
}

func (s *Store) installationPublished(id, version string) bool {
	installation, err := os.OpenRoot(s.installationPath(id, version))
	if err != nil {
		return false
	}
	defer installation.Close()
	data, err := installation.ReadFile(publicationRecordName)
	if err != nil {
		return false
	}
	var record PublicationRecord
	return json.Unmarshal(data, &record) == nil && record.SoftwareID == id && record.SoftwareVersion == version
}

func (s *Store) find(id, version string) (int, int) {
	for softwareIndex := range s.software {
		software := &s.software[softwareIndex]
		if software.SoftwareID != id {
			continue
		}
		for versionIndex := range software.Versions {
			if software.Versions[versionIndex].Definition.SoftwareVersion == version {
				return softwareIndex, versionIndex
			}
		}
		return softwareIndex, -1
	}
	return -1, -1
}

func (s *Store) list() []Software {
	s.mu.Lock()
	defer s.mu.Unlock()
	data, _ := json.Marshal(s.software)
	result := []Software{}
	_ = json.Unmarshal(data, &result)
	for i := range result {
		for j := range result[i].Versions {
			version := &result[i].Versions[j]
			version.Status = "unpublished"
			if version.Published {
				version.Status = "missing-installation"
				if s.installationPublished(result[i].SoftwareID, version.Definition.SoftwareVersion) {
					version.Status = "published"
				}
			}
		}
	}
	return result
}

func (s *Store) definition(id, version string) (Definition, error) {
	for _, software := range s.list() {
		if software.SoftwareID == id {
			for _, record := range software.Versions {
				if record.Definition.SoftwareVersion == version {
					return record.Definition, nil
				}
			}
		}
	}
	return Definition{}, problem(404, "Software version not found")
}

func (s *Store) update(definition Definition, create bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.busy {
		return problem(409, "Wait for the current filesystem operation to finish")
	}
	softwareIndex, versionIndex := s.find(definition.SoftwareID, definition.SoftwareVersion)
	if create && versionIndex >= 0 {
		return problem(409, "That software version already exists; edits do not create a new version")
	}
	if !create && versionIndex < 0 {
		return problem(404, "Software version not found")
	}
	previous, _ := yaml.Marshal(s.software)
	if softwareIndex < 0 {
		s.software = append(s.software, Software{SoftwareID: definition.SoftwareID, Versions: []Version{}})
		softwareIndex = len(s.software) - 1
	}
	if versionIndex < 0 {
		s.software[softwareIndex].Versions = append(s.software[softwareIndex].Versions, Version{Definition: definition})
	} else {
		s.software[softwareIndex].Versions[versionIndex].Definition = definition
	}
	if err := s.saveCatalog(); err != nil {
		_ = yaml.Unmarshal(previous, &s.software)
		return err
	}
	return nil
}

func (s *Store) activate(id, version string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.busy {
		return problem(409, "Wait for the current filesystem operation to finish")
	}
	i, j := s.find(id, version)
	if j < 0 {
		return problem(404, "Software version not found")
	}
	if !s.software[i].Versions[j].Published || !s.installationPublished(id, version) {
		return problem(409, "Publish an installation before activating this version")
	}
	previous := s.software[i].ActiveVersion
	s.software[i].ActiveVersion = version
	if err := s.saveCatalog(); err != nil {
		s.software[i].ActiveVersion = previous
		return err
	}
	return nil
}

func (s *Store) remove(id, version string, installationOnly bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.busy {
		return problem(409, "Wait for the current filesystem operation to finish")
	}
	i, j := s.find(id, version)
	if i < 0 || (version != "" && j < 0) {
		return problem(404, "Software version not found")
	}
	destination := filepath.Join(s.root, "software", id)
	if version != "" {
		destination = s.installationPath(id, version)
	}
	if err := os.RemoveAll(destination); err != nil {
		return err
	}
	if installationOnly {
		s.software[i].Versions[j].Published = false
	} else if version == "" || len(s.software[i].Versions) == 1 {
		s.software = append(s.software[:i], s.software[i+1:]...)
	} else {
		s.software[i].Versions = append(s.software[i].Versions[:j], s.software[i].Versions[j+1:]...)
	}
	if i < len(s.software) && s.software[i].SoftwareID == id && s.software[i].ActiveVersion == version {
		s.software[i].ActiveVersion = ""
	}
	return s.saveCatalog()
}

func (s *Store) operationList() []Operation {
	s.mu.Lock()
	defer s.mu.Unlock()
	result := append([]Operation{}, s.operations...)
	sort.Slice(result, func(i, j int) bool { return result[i].StartedAt.After(result[j].StartedAt) })
	return result
}
