package agent

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

func TestStreamerCredentialsDurablePrivateAndOffline(t *testing.T) {
	m, runtime, store := testManager(t)
	// An unreachable front desk must never participate in local launch preparation.
	m.config.Upstream = &UpstreamConfig{URL: "wss://offline.invalid/api/v1/authority/connect"}
	runtime.onCreate = func() {
		if len(store.state.StreamerCredentials["private"].Token) != 64 {
			t.Fatal("container create preceded durable credential")
		}
	}
	launchRunning(t, m, "private")
	token := store.state.StreamerCredentials["private"].Token
	if len(token) != 64 {
		t.Fatal("missing 256-bit credential")
	}
	if err := m.prepareStreamer("private"); err != nil {
		t.Fatal(err)
	}
	restored, err := NewManager(m.config, m.runtime, m.catalog, nil, store)
	if err != nil {
		t.Fatal(err)
	}
	if restored.state.StreamerCredentials["private"].Token != token {
		t.Fatal("credential changed across restart")
	}
	public := []any{m.Snapshot(), m.Observation(), store.state.Commands}
	for _, value := range public {
		data, err := json.Marshal(value)
		if err != nil || strings.Contains(string(data), token) || strings.Contains(string(data), "streamerCredentials") {
			t.Fatal("credential leaked into public projection")
		}
	}
	legacy := clone(store.state)
	legacy.Version = 3
	legacy.StreamerCredentials = nil
	migrated, err := NewManager(m.config, m.runtime, m.catalog, nil, &memoryStore{state: legacy})
	if err != nil {
		t.Fatal(err)
	}
	migrated.Reconcile(context.Background())
	if len(migrated.state.StreamerCredentials) != 0 {
		t.Fatal("migration invented credentials for existing container")
	}
	if migrated.StateID() != m.StateID() {
		t.Fatal("migration changed identity")
	}
}
