package agent

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"strings"
)

// Registration is passed only to container creation, never added to Workload.
type Registration struct {
	URL   string
	Token string
}

func (m *Manager) prepareStreamer(id string) error {
	return m.change(func(s *State) error {
		if s.StreamerCredentials[id].Token != "" {
			return nil
		}
		token := make([]byte, 32)
		if _, err := rand.Read(token); err != nil {
			return err
		}
		s.StreamerCredentials[id] = Registration{Token: hex.EncodeToString(token), URL: m.streamerURL(id)}
		return nil
	})
}
func (m *Manager) createWithStreamer(ctx context.Context, w Workload) error {
	runtime, ok := m.runtime.(interface {
		CreateWithRegistration(context.Context, Workload, Registration) error
	})
	if !ok {
		return m.runtime.Create(ctx, w)
	}
	m.mu.Lock()
	registration := m.state.StreamerCredentials[w.ID]
	m.mu.Unlock()
	if registration.URL == "" {
		registration = Registration{}
	}

	return runtime.CreateWithRegistration(ctx, w, registration)
}

// StreamerHashes exposes digests only to the independent authenticated publisher.
func (m *Manager) StreamerHashes() map[string]string {
	m.mu.Lock()
	defer m.mu.Unlock()
	result := map[string]string{}
	for id, credential := range m.state.StreamerCredentials {
		w := m.state.Workloads[id]
		if credential.URL == "" || credential.URL != m.streamerURL(id) || w.ID == "" || w.Terminal() || w.State == "stopping" {
			continue
		}
		digest := sha256.Sum256([]byte(credential.Token))
		result[id] = hex.EncodeToString(digest[:])
	}
	return result
}

func (m *Manager) streamerURL(id string) string {
	if m.config.Upstream == nil {
		return ""
	}
	return strings.TrimSuffix(m.config.Upstream.URL, protocol.Endpoint) + "/api/agents/connect/" + id
}
