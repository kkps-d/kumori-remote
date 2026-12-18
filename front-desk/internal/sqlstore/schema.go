package sqlstore

import (
	"database/sql"
	"fmt"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
)

var schema = []string{
	`CREATE TABLE accounts(id TEXT PRIMARY KEY NOT NULL, username TEXT NOT NULL UNIQUE, player_id TEXT NOT NULL UNIQUE, data TEXT NOT NULL)`,
	`CREATE TABLE sessions(id TEXT PRIMARY KEY NOT NULL, account_id TEXT NOT NULL REFERENCES accounts(id), data TEXT NOT NULL)`,
	`CREATE TABLE authority(id TEXT PRIMARY KEY NOT NULL CHECK(id='execution'), data TEXT NOT NULL)`,
	`CREATE TABLE observation(id TEXT PRIMARY KEY NOT NULL CHECK(id='execution') REFERENCES authority(id), data TEXT NOT NULL)`,
	`CREATE TABLE intents(id TEXT PRIMARY KEY NOT NULL, account_id TEXT NOT NULL REFERENCES accounts(id), data TEXT NOT NULL)`,
	`CREATE TABLE commands(id TEXT PRIMARY KEY NOT NULL, intent_id TEXT NOT NULL REFERENCES intents(id), data TEXT NOT NULL)`,
	`CREATE TABLE requests(id TEXT PRIMARY KEY NOT NULL, actor_id TEXT NOT NULL REFERENCES accounts(id), intent_id TEXT NOT NULL REFERENCES intents(id), data TEXT NOT NULL)`,
}

func createSchema(tx *sql.Tx) error {
	for _, statement := range schema {
		if _, err := tx.Exec(statement); err != nil {
			return err
		}
	}
	return nil
}
func (s *Store) migrate() error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`CREATE TABLE IF NOT EXISTS metadata (id TEXT PRIMARY KEY NOT NULL,value TEXT NOT NULL)`); err != nil {
		return err
	}
	var version string
	err = tx.QueryRow(`SELECT value FROM metadata WHERE id='schemaVersion'`).Scan(&version)
	if err != nil && err != sql.ErrNoRows {
		return err
	}
	switch version {
	case "":
		if err := createSchema(tx); err != nil {
			return err
		}
		id, err := protocol.NewID()
		if err != nil {
			return err
		}
		if _, err := tx.Exec(`INSERT INTO metadata(id,value) VALUES('schemaVersion','2'),('serviceId',?)`, id); err != nil {
			return err
		}
	case "1":
		if err := migrateLegacy(tx); err != nil {
			return err
		}
	case "2", "3", "4":
	default:
		return fmt.Errorf("unsupported database schema")
	}
	if _, err := tx.Exec(`CREATE TABLE IF NOT EXISTS artwork_blobs(digest TEXT PRIMARY KEY NOT NULL, content_type TEXT NOT NULL, data BLOB NOT NULL)`); err != nil {
		return err
	}
	if _, err := tx.Exec(`CREATE TABLE IF NOT EXISTS artwork(id TEXT PRIMARY KEY NOT NULL, digest TEXT NOT NULL REFERENCES artwork_blobs(digest))`); err != nil {
		return err
	}
	if _, err := tx.Exec(`CREATE TABLE IF NOT EXISTS streamer_grants(id TEXT PRIMARY KEY NOT NULL, data TEXT NOT NULL)`); err != nil {
		return err
	}
	if _, err := tx.Exec(`UPDATE metadata SET value='4' WHERE id='schemaVersion'`); err != nil {
		return err
	}
	return tx.Commit()
}
