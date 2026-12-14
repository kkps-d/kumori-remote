package sqlstore

import (
	"context"
	"errors"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
	"os"
	"path/filepath"
	"testing"
)

func TestExclusiveDurabilityAndSingleAuthority(t *testing.T) {
	ctx := context.Background()
	directory := t.TempDir()
	store, err := Open(directory)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := Open(directory); err == nil {
		t.Fatal("concurrent daemon opened state")
	}
	before, err := store.Read(ctx)
	if err != nil {
		t.Fatal(err)
	}
	err = store.Transact(ctx, func(s *domain.State) error {
		s.Accounts["account"] = domain.StoredAccount{Account: domain.Account{ID: "account", Username: "alice", Enabled: true}, PlayerID: "player"}
		s.Authority = &domain.StoredAuthority{Authority: domain.Authority{ID: "node", Kind: "standalone", StateID: "state", Enabled: true}}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	err = store.Transact(ctx, func(s *domain.State) error {
		s.Accounts["other"] = domain.StoredAccount{Account: domain.Account{ID: "other", Username: "bob", Enabled: true}, PlayerID: "player"}
		return nil
	})
	if err == nil {
		t.Fatal("two accounts claimed one player identity")
	}
	err = store.Transact(ctx, func(s *domain.State) error { s.Authority.ID = "replacement"; return nil })
	if err == nil {
		t.Fatal("authority silently replaced")
	}
	err = store.Transact(ctx, func(s *domain.State) error {
		s.Accounts["account"] = domain.StoredAccount{}
		return errors.New("abort")
	})
	if err == nil {
		t.Fatal("callback error ignored")
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err = Open(directory)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	state, err := store.Read(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if state.ServiceID != before.ServiceID || len(state.Accounts) != 1 || state.Authority == nil || state.Authority.ID != "node" || state.Accounts["account"].PlayerID != "player" {
		t.Fatal("durable identity lost")
	}
	info, err := os.Stat(filepath.Join(directory, "front-desk.sqlite"))
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatal("database is not private")
	}
}
func TestSchemaMismatchFailsClosed(t *testing.T) {
	store, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	if _, err := store.db.Exec(`UPDATE metadata SET value='999' WHERE id='schemaVersion'`); err != nil {
		t.Fatal(err)
	}
	if err := store.migrate(); err == nil {
		t.Fatal("unknown schema accepted")
	}
}
