package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"time"
)

func (s *Store) stagingDirectories() ([]string, error) {
	entries, err := os.ReadDir(filepath.Join(s.root, "staging"))
	if err != nil {
		return nil, err
	}
	result := []string{}
	for _, entry := range entries {
		if entry.IsDir() && validIdentifier(entry.Name()) {
			result = append(result, entry.Name())
		}
	}
	return result, nil
}

func (s *Store) startOperation(id, version, staging string) (Operation, error) {
	if !validIdentifier(staging) {
		return Operation{}, problem(400, "Choose a staging directory")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.busy {
		return Operation{}, problem(409, "A filesystem operation is already running")
	}
	_, j := s.find(id, version)
	if j < 0 {
		return Operation{}, problem(404, "Software version not found")
	}
	if _, err := os.Lstat(s.installationPath(id, version)); !errors.Is(err, os.ErrNotExist) {
		return Operation{}, problem(409, "Remove the existing installation explicitly before publishing a replacement")
	}
	source := filepath.Join(s.root, "staging", staging)
	info, err := os.Lstat(source)
	if err != nil || !info.IsDir() {
		return Operation{}, problem(400, "Staging directory is missing or is not a real directory")
	}
	operation := Operation{
		ID: randomID(), SoftwareID: id, SoftwareVersion: version, StagingName: staging,
		Status: "running", StartedAt: time.Now().UTC(),
	}
	if err := s.saveOperation(operation); err != nil {
		return Operation{}, err
	}
	s.operations = append(s.operations, operation)
	s.busy = true
	s.workers.Add(1)
	go s.runOperation(operation)
	return operation, nil
}

func (s *Store) recordProgress(operation Operation) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.saveOperation(operation); err != nil {
		return err
	}
	for i := range s.operations {
		if s.operations[i].ID == operation.ID {
			s.operations[i] = operation
			break
		}
	}
	return nil
}

func (s *Store) runOperation(operation Operation) {
	defer s.workers.Done()
	source := filepath.Join(s.root, "staging", operation.StagingName)
	lastProgress := time.Now()
	operationError := checkInstallationPaths(source, func() error {
		operation.EntriesChecked++
		if time.Since(lastProgress) < time.Second {
			return nil
		}
		lastProgress = time.Now()
		return s.recordProgress(operation)
	})
	if operationError == nil {
		record := PublicationRecord{SoftwareID: operation.SoftwareID, SoftwareVersion: operation.SoftwareVersion}
		data, err := json.MarshalIndent(record, "", "  ")
		if err == nil {
			err = atomicWrite(filepath.Join(source, publicationRecordName), data, 0o644)
		}
		if err == nil {
			err = os.MkdirAll(filepath.Dir(s.installationPath(operation.SoftwareID, operation.SoftwareVersion)), 0o755)
		}
		if err == nil {
			err = os.Rename(source, s.installationPath(operation.SoftwareID, operation.SoftwareVersion))
		}
		if err == nil {
			// Persist both sides of the rename before recording publication in the catalog.
			for _, directory := range []string{filepath.Dir(source), filepath.Dir(s.installationPath(operation.SoftwareID, operation.SoftwareVersion))} {
				handle, openError := os.Open(directory)
				if openError != nil {
					err = openError
					break
				}
				err = handle.Sync()
				handle.Close()
				if err != nil {
					break
				}
			}
		}
		operationError = err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	defer func() { s.busy = false }()
	if s.installationPublished(operation.SoftwareID, operation.SoftwareVersion) {
		i, j := s.find(operation.SoftwareID, operation.SoftwareVersion)
		if j >= 0 {
			s.software[i].Versions[j].Published = true
			if err := s.saveCatalog(); err != nil {
				operationError = err
			}
		}
	}
	operation.Status = "succeeded"
	if operationError != nil {
		operation.Status = "failed"
		operation.Error = operationError.Error()
	}
	operation.FinishedAt = time.Now().UTC()
	for i := range s.operations {
		if s.operations[i].ID == operation.ID {
			s.operations[i] = operation
		}
	}
	if err := s.saveOperation(operation); err != nil {
		slog.Error("persist operation result", "operation", operation.ID, "error", err)
	}
}

// This checks storage boundaries, not installation completeness or game contents.
func checkInstallationPaths(directory string, progress func() error) error {
	root, err := os.OpenRoot(directory)
	if err != nil {
		return err
	}
	defer root.Close()
	return fs.WalkDir(root.FS(), ".", func(name string, entry fs.DirEntry, walkError error) error {
		if walkError != nil {
			return walkError
		}
		if name == "." {
			return nil
		}
		if !relativeFile(name) {
			return fmt.Errorf("unsupported installation path: %s", name)
		}
		if name == publicationRecordName {
			if !entry.Type().IsRegular() {
				return fmt.Errorf("reserved publication record must be a regular file: %s", name)
			}
			return nil
		}
		if entry.Type()&os.ModeSymlink != 0 {
			// OpenRoot resolves the complete chain and refuses links outside this installation.
			if _, err := root.Stat(name); err != nil {
				return fmt.Errorf("link must resolve within this installation: %s: %w", name, err)
			}
			target, err := root.Readlink(name)
			if err != nil || filepath.IsAbs(target) {
				return fmt.Errorf("link must use a relative target: %s", name)
			}
		} else if !entry.IsDir() && !entry.Type().IsRegular() {
			return fmt.Errorf("special files are not accepted in installations: %s", name)
		}
		return progress()
	})
}
