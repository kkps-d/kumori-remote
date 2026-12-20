// Package sqlstore owns SQLite schema and persistence. Domain transactions are
// serialized for this single-instance service; only changed records are written.
package sqlstore

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"

	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
	_ "modernc.org/sqlite"
)

type Store struct {
	mu   sync.Mutex
	db   *sql.DB
	lock *stateLock
}

func Open(directory string) (*Store, error) {
	if err := os.MkdirAll(directory, 0700); err != nil {
		return nil, err
	}
	if err := os.Chmod(directory, 0700); err != nil {
		return nil, err
	}
	lock, err := lockState(filepath.Join(directory, "daemon.lock"))
	if err != nil {
		return nil, err
	}
	databaseURL := url.URL{Scheme: "file", Path: filepath.Join(directory, "front-desk.sqlite")}
	options := url.Values{}
	// Apply connection-local settings on every connection, including replacements.
	for _, pragma := range []string{"busy_timeout(5000)", "foreign_keys(ON)", "synchronous(FULL)"} {
		options.Add("_pragma", pragma)
	}
	databaseURL.RawQuery = options.Encode()
	db, err := sql.Open("sqlite", databaseURL.String())
	if err != nil {
		lock.close()
		return nil, err
	}
	db.SetMaxOpenConns(1)
	store := &Store{db: db, lock: lock}
	for _, pragma := range []string{"PRAGMA journal_mode=WAL"} {
		if _, err := db.Exec(pragma); err != nil {
			store.Close()
			return nil, err
		}
	}
	if err := store.migrate(); err != nil {
		store.Close()
		return nil, err
	}
	if err := os.Chmod(filepath.Join(directory, "front-desk.sqlite"), 0600); err != nil {
		store.Close()
		return nil, err
	}
	return store, nil
}
func (s *Store) Close() error {
	err := s.db.Close()
	lockErr := s.lock.close()
	if err != nil {
		return err
	}
	return lockErr
}
func load[T any](ctx context.Context, tx *sql.Tx, table string) (map[string]T, error) {
	rows, err := tx.QueryContext(ctx, "SELECT id,data FROM "+table)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := map[string]T{}
	for rows.Next() {
		var id, data string
		var value T
		if err := rows.Scan(&id, &data); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(data), &value); err != nil {
			return nil, fmt.Errorf("invalid persisted %s record", table)
		}
		result[id] = value
	}
	return result, rows.Err()
}
func read(ctx context.Context, tx *sql.Tx) (domain.State, error) {
	var state domain.State
	if err := tx.QueryRowContext(ctx, `SELECT value FROM metadata WHERE id='serviceId'`).Scan(&state.ServiceID); err != nil {
		return state, err
	}
	var err error
	if state.Accounts, err = load[domain.StoredAccount](ctx, tx, "accounts"); err != nil {
		return state, err
	}
	if state.Sessions, err = load[domain.Session](ctx, tx, "sessions"); err != nil {
		return state, err
	}
	authorities, err := load[domain.StoredAuthority](ctx, tx, "authority")
	if err != nil {
		return state, err
	}
	if authority, exists := authorities["execution"]; exists {
		state.Authority = &authority
	}
	observations, err := load[domain.Observation](ctx, tx, "observation")
	if err != nil {
		return state, err
	}
	state.Observation = observations["execution"]
	if state.Intents, err = load[domain.Intent](ctx, tx, "intents"); err != nil {
		return state, err
	}
	if state.Commands, err = load[domain.Dispatch](ctx, tx, "commands"); err != nil {
		return state, err
	}
	if state.Requests, err = load[domain.Request](ctx, tx, "requests"); err != nil {
		return state, err
	}
	if state.StreamerGrants, err = load[domain.StreamerGrant](ctx, tx, "streamer_grants"); err != nil {
		return state, err
	}
	return state, nil
}
func (s *Store) Read(ctx context.Context) (domain.State, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return domain.State{}, err
	}
	defer tx.Rollback()
	return read(ctx, tx)
}
func syncRecords[T any](ctx context.Context, tx *sql.Tx, table string, before, after map[string]T, columns string, args func(T) []any) error {
	for id := range before {
		if _, ok := after[id]; !ok {
			if _, err := tx.ExecContext(ctx, "DELETE FROM "+table+" WHERE id=?", id); err != nil {
				return err
			}
		}
	}
	for id, value := range after {
		if old, ok := before[id]; ok && reflect.DeepEqual(old, value) {
			continue
		}
		data, err := json.Marshal(value)
		if err != nil {
			return err
		}
		values := []any{id, string(data)}
		values = append(values, args(value)...)
		placeholders := "?,?"
		for range values[2:] {
			placeholders += ",?"
		}
		// Identifiers come exclusively from this adapter's fixed schema.
		updates := "data=excluded.data"
		for _, column := range strings.Split(strings.TrimPrefix(columns, ","), ",") {
			if column != "" {
				updates += "," + column + "=excluded." + column
			}
		}
		query := "INSERT INTO " + table + "(id,data" + columns + ") VALUES(" + placeholders + ") ON CONFLICT(id) DO UPDATE SET " + updates
		if _, err := tx.ExecContext(ctx, query, values...); err != nil {
			return err
		}
	}
	return nil
}
func (s *Store) Transact(ctx context.Context, fn func(*domain.State) error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	state, err := read(ctx, tx)
	if err != nil {
		return err
	}
	encoded, err := json.Marshal(state)
	if err != nil {
		return err
	}
	var before domain.State
	if err := json.Unmarshal(encoded, &before); err != nil {
		return err
	}
	if err := fn(&state); err != nil {
		return err
	}
	domain.RevokeStreamers(&state)
	if state.ServiceID != before.ServiceID {
		return fmt.Errorf("service identity is immutable")
	}
	if err := save(ctx, tx, before, state); err != nil {
		return err
	}
	return tx.Commit()
}
func save(ctx context.Context, tx *sql.Tx, before, state domain.State) error {
	if err := syncRecords(ctx, tx, "streamer_grants", before.StreamerGrants, state.StreamerGrants, "", func(domain.StreamerGrant) []any { return nil }); err != nil {
		return err
	}
	if err := validateState(state, before); err != nil {
		return err
	}
	if err := syncRecords(ctx, tx, "accounts", before.Accounts, state.Accounts, ",username,player_id", func(v domain.StoredAccount) []any { return []any{v.Username, v.PlayerID} }); err != nil {
		return err
	}
	if err := syncRecords(ctx, tx, "sessions", before.Sessions, state.Sessions, ",account_id", func(v domain.Session) []any { return []any{v.AccountID} }); err != nil {
		return err
	}
	if err := syncSingleton(ctx, tx, "authority", before.Authority, state.Authority); err != nil {
		return err
	}
	if state.Authority != nil {
		if err := syncSingleton(ctx, tx, "observation", before.Observation, state.Observation); err != nil {
			return err
		}
	}
	if err := syncRecords(ctx, tx, "intents", before.Intents, state.Intents, ",account_id", func(v domain.Intent) []any { return []any{v.AccountID} }); err != nil {
		return err
	}
	if err := syncRecords(ctx, tx, "commands", before.Commands, state.Commands, ",intent_id", func(v domain.Dispatch) []any { return []any{v.IntentID} }); err != nil {
		return err
	}
	if err := syncRecords(ctx, tx, "requests", before.Requests, state.Requests, ",actor_id,intent_id", func(v domain.Request) []any { return []any{v.ActorID, v.IntentID} }); err != nil {
		return err
	}
	return nil
}

func syncSingleton(ctx context.Context, tx *sql.Tx, table string, before, after any) error {
	if reflect.DeepEqual(before, after) {
		return nil
	}
	data, err := json.Marshal(after)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO "+table+"(id,data) VALUES('execution',?) ON CONFLICT(id) DO UPDATE SET data=excluded.data", string(data))
	return err
}
func validateState(state, before domain.State) error {
	for id, old := range before.StreamerGrants {
		next, exists := state.StreamerGrants[id]
		if !exists || old.Revoked && !next.Revoked || old.TokenHash != "" && old.TokenHash != next.TokenHash || old.AuthorityID != next.AuthorityID || old.StateID != next.StateID {
			return fmt.Errorf("streamer grant identity and revocation are immutable")
		}
	}

	if before.Authority != nil && (state.Authority == nil || state.Authority.ID != before.Authority.ID || state.Authority.Kind != before.Authority.Kind || state.Authority.StateID != before.Authority.StateID) {
		return fmt.Errorf("execution authority identity is immutable")
	}
	if state.Authority != nil {
		a := state.Authority
		if !protocol.ValidID(a.ID) || !protocol.ValidID(a.StateID) || (a.Kind != "standalone" && a.Kind != "plexus") {
			return fmt.Errorf("invalid execution authority")
		}
	}
	for id, account := range state.Accounts {
		if !protocol.ValidID(account.PlayerID) {
			return fmt.Errorf("invalid account player identity")
		}
		if old, exists := before.Accounts[id]; exists && old.PlayerID != account.PlayerID {
			return fmt.Errorf("account player identity is immutable")
		}
	}
	return nil
}
