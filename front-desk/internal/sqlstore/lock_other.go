//go:build !linux

package sqlstore

import "fmt"

type stateLock struct{}

func lockState(string) (*stateLock, error) {
	return nil, fmt.Errorf("front-desk state ownership currently requires Linux")
}
func (*stateLock) close() error { return nil }
