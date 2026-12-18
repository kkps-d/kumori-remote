package sqlstore

import (
	"context"
	"reflect"
	"testing"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
)

func TestStreamerSchemaMigrationAndTerminalTombstone(t *testing.T) {
	dir := t.TempDir()
	store, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	if err := store.Transact(ctx, func(s *domain.State) error {
		s.Authority = &domain.StoredAuthority{Authority: domain.Authority{ID: "node", StateID: "state", Kind: "standalone", Enabled: true}}
		s.Observation.Workloads = map[string]protocol.Workload{"game": {WorkloadID: "game", State: "stopped"}}
		s.Observation.Inventory = protocol.Check{Reason: "incomplete"}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	before, _ := store.Read(ctx)
	if len(before.StreamerGrants) != 0 {
		t.Fatal("incomplete inventory revoked grant")
	}
	if _, err := store.db.Exec(`DROP TABLE streamer_grants`); err != nil {
		t.Fatal(err)
	}
	if _, err := store.db.Exec(`UPDATE metadata SET value='3' WHERE id='schemaVersion'`); err != nil {
		t.Fatal(err)
	}
	store.Close()
	store, err = Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	after, _ := store.Read(ctx)
	if !reflect.DeepEqual(before, after) {
		t.Fatal("v3 migration changed existing state")
	}
	if err := store.Transact(ctx, func(s *domain.State) error { s.Observation.Inventory = protocol.Check{Ready: true}; return nil }); err != nil {
		t.Fatal(err)
	}
	after, _ = store.Read(ctx)
	if !after.StreamerGrants["game"].Revoked {
		t.Fatal("coherent terminal observation did not retain tombstone")
	}
}
