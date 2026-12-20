package sqlstore

import (
	"context"
	"database/sql/driver"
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

func TestAccountRenameUpdatesIndexedUsername(t *testing.T) {
	store, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	ctx := context.Background()
	if err := store.Transact(ctx, func(s *domain.State) error {
		s.Accounts["a"] = domain.StoredAccount{Account: domain.Account{ID: "a", Username: "old"}, PlayerID: "player-a"}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if err := store.Transact(ctx, func(s *domain.State) error { a := s.Accounts["a"]; a.Username = "new"; s.Accounts["a"] = a; return nil }); err != nil {
		t.Fatal(err)
	}
	var name string
	if err := store.db.QueryRowContext(ctx, "SELECT username FROM accounts WHERE id='a'").Scan(&name); err != nil || name != "new" {
		t.Fatal(name, err)
	}
	if err := store.Transact(ctx, func(s *domain.State) error {
		s.Accounts["b"] = domain.StoredAccount{Account: domain.Account{ID: "b", Username: "old"}, PlayerID: "player-b"}
		return nil
	}); err != nil {
		t.Fatal("old name incorrectly reserved", err)
	}
	if err := store.Transact(ctx, func(s *domain.State) error {
		s.Accounts["c"] = domain.StoredAccount{Account: domain.Account{ID: "c", Username: "new"}, PlayerID: "player-c"}
		return nil
	}); err == nil {
		t.Fatal("duplicate renamed username accepted")
	}
}

func TestReplacementSQLiteConnectionKeepsDurabilityAndForeignKeys(t *testing.T) {
	store, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	ctx := context.Background()
	connection, err := store.db.Conn(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if err := connection.Raw(func(any) error { return driver.ErrBadConn }); !errors.Is(err, driver.ErrBadConn) {
		t.Fatal(err)
	}
	connection.Close()
	for pragma, want := range map[string]int{"foreign_keys": 1, "synchronous": 2, "busy_timeout": 5000} {
		var got int
		if err := store.db.QueryRowContext(ctx, "PRAGMA "+pragma).Scan(&got); err != nil || got != want {
			t.Fatal(pragma, got, err)
		}
	}
}
