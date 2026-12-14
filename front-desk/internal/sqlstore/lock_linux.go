package sqlstore

import (
	"fmt"
	"os"
	"syscall"
)

type stateLock struct{ file *os.File }

func lockState(path string) (*stateLock, error) {
	file, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	if err := syscall.Flock(int(file.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		file.Close()
		return nil, fmt.Errorf("state directory is already in use: %w", err)
	}
	return &stateLock{file}, nil
}
func (l *stateLock) close() error { return l.file.Close() }
