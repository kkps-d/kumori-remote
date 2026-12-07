package main

import (
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"syscall"
)

func lockStorage(root string) (*os.File, error) {
	if err := os.MkdirAll(root, 0o750); err != nil {
		return nil, err
	}
	file, err := os.OpenFile(filepath.Join(root, ".repository.lock"), os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return nil, err
	}
	if err := syscall.Flock(int(file.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		file.Close()
		return nil, fmt.Errorf("repository storage is already owned by another service instance: %w", err)
	}
	return file, nil
}

func (a *App) storage(w http.ResponseWriter, r *http.Request) {
	var stats syscall.Statfs_t
	if err := syscall.Statfs(a.store.root, &stats); err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{
		"total_bytes":       stats.Blocks * uint64(stats.Bsize),
		"available_bytes":   stats.Bavail * uint64(stats.Bsize),
		"software_share":    map[string]string{"server": a.config.NFSHost, "port": a.config.NFSPort, "export_path": a.config.NFSExport, "protocol": "nfs4", "access": "read-only", "allowed_subnet": a.config.LANSubnet},
		"staging_directory": "staging",
	})
}
