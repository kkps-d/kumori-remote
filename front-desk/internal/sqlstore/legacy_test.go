package sqlstore

import (
	"context"
	"database/sql"
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"
	"time"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
)

func legacyDatabase(t *testing.T, directory string) *sql.DB {
	t.Helper()
	db, err := sql.Open("sqlite", filepath.Join(directory, "front-desk.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	statements := []string{
		`PRAGMA foreign_keys=ON`,
		`CREATE TABLE metadata(id TEXT PRIMARY KEY NOT NULL,value TEXT NOT NULL)`,
		`INSERT INTO metadata VALUES('schemaVersion','1'),('serviceId','service-original')`,
		`CREATE TABLE accounts(id TEXT PRIMARY KEY NOT NULL,username TEXT NOT NULL UNIQUE,data TEXT NOT NULL)`,
		`CREATE TABLE nodes(id TEXT PRIMARY KEY NOT NULL,data TEXT NOT NULL)`,
		`CREATE TABLE sessions(id TEXT PRIMARY KEY NOT NULL,account_id TEXT NOT NULL REFERENCES accounts(id),data TEXT NOT NULL)`,
		`CREATE TABLE bindings(id TEXT PRIMARY KEY NOT NULL,account_id TEXT NOT NULL REFERENCES accounts(id),node_id TEXT NOT NULL REFERENCES nodes(id),user_id TEXT NOT NULL,data TEXT NOT NULL,UNIQUE(account_id,node_id),UNIQUE(node_id,user_id))`,
		`CREATE TABLE observations(id TEXT PRIMARY KEY NOT NULL REFERENCES nodes(id),data TEXT NOT NULL)`,
		`CREATE TABLE intents(id TEXT PRIMARY KEY NOT NULL,account_id TEXT NOT NULL REFERENCES accounts(id),node_id TEXT NOT NULL REFERENCES nodes(id),data TEXT NOT NULL)`,
		`CREATE TABLE commands(id TEXT PRIMARY KEY NOT NULL,intent_id TEXT NOT NULL REFERENCES intents(id),node_id TEXT NOT NULL REFERENCES nodes(id),data TEXT NOT NULL)`,
		`CREATE TABLE requests(id TEXT PRIMARY KEY NOT NULL,actor_id TEXT NOT NULL REFERENCES accounts(id),intent_id TEXT NOT NULL REFERENCES intents(id),data TEXT NOT NULL)`,
	}
	for _, statement := range statements {
		if _, err := db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	return db
}
func legacyInsert(t *testing.T, db *sql.DB, query string, value any, columns ...any) {
	t.Helper()
	data, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	columns = append(columns, string(data))
	if _, err := db.Exec(query, columns...); err != nil {
		t.Fatal(err)
	}
}
func TestLegacySingleAuthorityPreservesOwnershipAndHistory(t *testing.T) {
	directory := t.TempDir()
	db := legacyDatabase(t, directory)
	now := time.Now().UTC()
	legacyInsert(t, db, `INSERT INTO accounts(id,username,data) VALUES('account','alice',?)`, map[string]any{"accountId": "account", "username": "alice", "role": "user", "enabled": true, "passwordHash": "existing-password-hash"})
	legacyInsert(t, db, `INSERT INTO nodes(id,data) VALUES('node',?)`, map[string]any{"nodeId": "node", "stateId": "existing-state", "enabled": true, "tokenHash": "existing-token-digest"})
	legacyInsert(t, db, `INSERT INTO bindings(id,account_id,node_id,user_id,data) VALUES('binding','account','node','existing-save',?)`, map[string]string{"accountId": "account", "nodeId": "node", "userId": "existing-save"})
	legacyInsert(t, db, `INSERT INTO sessions(id,account_id,data) VALUES('session','account',?)`, domain.Session{AccountID: "account", CSRF: "csrf", Expires: now.Add(time.Hour)})
	display := protocol.Display{Width: 1280, Height: 720, FPS: 45}
	workload := protocol.Workload{WorkloadID: "work", UserID: "existing-save", SoftwareID: "openarena", SoftwareVersion: "0.8.8", State: "running", Display: display, CreatedAt: now, UpdatedAt: now}
	observation := domain.Observation{ConnectionID: "old-connection", Sequence: 9, Workloads: map[string]protocol.Workload{"work": workload}, Users: map[string]protocol.User{"existing-save": {UserID: "existing-save", DisplayName: "Alice", CreatedAt: now, UpdatedAt: now}}, Catalog: map[string]protocol.CatalogEntry{}}
	legacyInsert(t, db, `INSERT INTO observations(id,data) VALUES('node',?)`, observation)
	intent := struct {
		domain.Intent
		NodeID string `json:"nodeId"`
	}{domain.Intent{ID: "intent", AccountID: "account", UserID: "existing-save", SoftwareID: "openarena", RequestedWorkloadID: "work", ActualWorkloadID: "work", Status: "accepted", Desired: "running", Created: now}, "node"}
	legacyInsert(t, db, `INSERT INTO intents(id,account_id,node_id,data) VALUES('intent','account','node',?)`, intent)
	reused := false
	result := protocol.Result{Header: protocol.Header{Type: "result", ConnectionID: "old-connection"}, CommandID: "command", Operation: protocol.Play, Outcome: protocol.Accepted, WorkloadID: "work", Reused: &reused, Display: &display}
	dispatch := struct {
		domain.Dispatch
		NodeID string `json:"nodeId"`
	}{domain.Dispatch{ID: "command", IntentID: "intent", Operation: protocol.Play, Command: protocol.Command{CommandID: "command", WorkloadID: "work", UserID: "existing-save", SoftwareID: "openarena", SoftwareVersion: "0.8.8", CatalogRevision: "revision", ExpiresAt: now.Add(time.Minute)}, SentAt: now, Result: &result, Finished: true}, "node"}
	legacyInsert(t, db, `INSERT INTO commands(id,intent_id,node_id,data) VALUES('command','intent','node',?)`, dispatch)
	rejection := struct {
		domain.Dispatch
		NodeID string `json:"nodeId"`
	}{domain.Dispatch{ID: "rejected-stop", IntentID: "intent", Operation: protocol.Stop, Command: protocol.Command{CommandID: "rejected-stop", WorkloadID: "work", ExpiresAt: now.Add(-time.Hour)}, SentAt: now.Add(-time.Hour), Finished: true, Result: &protocol.Result{Header: protocol.Header{Type: "result", ConnectionID: "old-connection"}, CommandID: "rejected-stop", Operation: protocol.Stop, Outcome: protocol.Rejected, Code: protocol.CommandExpired, Message: "expired"}}, "node"}
	legacyInsert(t, db, `INSERT INTO commands(id,intent_id,node_id,data) VALUES('rejected-stop','intent','node',?)`, rejection)

	body := `{"accountId":"account","softwareId":"openarena","softwareVersion":"0.8.8","catalogRevision":"original-revision"}`
	request := domain.Request{ActorID: "account", IntentID: "intent", Semantic: `play:{"NodeID":"node","Body":` + body + `}`}
	legacyInsert(t, db, `INSERT INTO requests(id,actor_id,intent_id,data) VALUES('request','account','intent',?)`, request)
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	store, err := Open(directory)
	if err != nil {
		t.Fatal(err)
	}
	state, err := store.Read(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if state.ServiceID != "service-original" || state.Authority == nil || state.Authority.ID != "node" || state.Authority.Kind != "standalone" || state.Authority.StateID != "existing-state" || state.Authority.TokenHash != "existing-token-digest" {
		t.Fatal("migration changed execution identity or credentials")
	}
	if state.Accounts["account"].PlayerID != "existing-save" || state.Accounts["account"].PasswordHash != "existing-password-hash" || state.Sessions["session"].AccountID != "account" {
		t.Fatal("migration changed account or player ownership")
	}
	if state.Observation.Workloads["work"].Display.FPS != 45 || state.Commands["command"].Result.Outcome != protocol.Accepted || state.Commands["rejected-stop"].Result.Outcome != protocol.Rejected || state.Intents["intent"].ActualWorkloadID != "work" || state.Requests["request"].Semantic != "play:"+body {
		t.Fatal("migration lost lifecycle or idempotency history")
	}
	for _, table := range []string{"nodes", "bindings", "observations"} {
		var count int
		if err := store.db.QueryRow(`SELECT count(*) FROM sqlite_schema WHERE type='table' AND name=?`, table).Scan(&count); err != nil || count != 0 {
			t.Fatal("legacy multi-node table retained")
		}
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	again, err := Open(directory)
	if err != nil {
		t.Fatal(err)
	}
	defer again.Close()
	restored, _ := again.Read(context.Background())
	if restored.Accounts["account"].PlayerID != "existing-save" || len(restored.Commands) != 2 {
		t.Fatal("upgraded records did not survive restart")
	}
}
func TestLegacyMultiNodeUpgradeFailsWithoutMutation(t *testing.T) {
	directory := t.TempDir()
	db := legacyDatabase(t, directory)
	for _, id := range []string{"first", "second"} {
		legacyInsert(t, db, `INSERT INTO nodes(id,data) VALUES(?,?)`, map[string]any{"nodeId": id, "stateId": "state", "enabled": true}, id)
	}
	db.Close()
	if store, err := Open(directory); err == nil {
		store.Close()
		t.Fatal("multi-node state was silently collapsed")
	} else if !strings.Contains(err.Error(), "multiple nodes") {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", filepath.Join(directory, "front-desk.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var version string
	var count int
	if err := db.QueryRow(`SELECT value FROM metadata WHERE id='schemaVersion'`).Scan(&version); err != nil {
		t.Fatal(err)
	}
	if err := db.QueryRow(`SELECT count(*) FROM nodes`).Scan(&count); err != nil {
		t.Fatal(err)
	}
	if version != "1" || count != 2 {
		t.Fatal("failed migration modified legacy state")
	}
}
func TestLegacyAccountWithoutAuthorityReceivesStablePlayerID(t *testing.T) {
	directory := t.TempDir()
	db := legacyDatabase(t, directory)
	legacyInsert(t, db, `INSERT INTO accounts(id,username,data) VALUES('account','alice',?)`, map[string]any{"accountId": "account", "username": "alice", "role": "user", "enabled": true})
	db.Close()
	store, err := Open(directory)
	if err != nil {
		t.Fatal(err)
	}
	state, err := store.Read(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	playerID := state.Accounts["account"].PlayerID
	if !protocol.ValidID(playerID) || state.Authority != nil {
		t.Fatal("unexpected generated identity")
	}
	store.Close()
	store, err = Open(directory)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	state, _ = store.Read(context.Background())
	if state.Accounts["account"].PlayerID != playerID {
		t.Fatal("player identity changed on restart")
	}
}
