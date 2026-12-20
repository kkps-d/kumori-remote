package agent

import (
	"os"
	"path/filepath"
	"testing"
)

func TestPrivateCredentialReadsEnforceModeTypeAndBounds(t *testing.T) {
	directory := t.TempDir()
	path := filepath.Join(directory, "credential")
	if err := os.WriteFile(path, []byte("secret"), 0600); err != nil {
		t.Fatal(err)
	}
	if data, err := ReadPrivateFile(path, 6); err != nil || string(data) != "secret" {
		t.Fatal("private credential rejected", err)
	}
	if _, err := ReadPrivateFile(path, 5); err == nil {
		t.Fatal("oversized credential accepted")
	}
	if err := os.Chmod(path, 0644); err != nil {
		t.Fatal(err)
	}
	if _, err := ReadPrivateFile(path, 10); err == nil {
		t.Fatal("public credential accepted")
	}
	if _, err := ReadPrivateFile(directory, 10); err == nil {
		t.Fatal("directory accepted")
	}
}
