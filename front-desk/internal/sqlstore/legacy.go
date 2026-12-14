package sqlstore

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
)

// Only this migration understands the abandoned multi-node schema. Never select
// a host implicitly: doing so could orphan accepted commands or player storage.
func migrateLegacy(tx *sql.Tx) error {
	ctx := context.Background()
	nodes, err := load[struct {
		ID        string `json:"nodeId"`
		StateID   string `json:"stateId"`
		Enabled   bool   `json:"enabled"`
		TokenHash string `json:"tokenHash"`
	}](ctx, tx, "nodes")
	if err != nil {
		return err
	}
	if len(nodes) > 1 {
		return fmt.Errorf("legacy state contains multiple nodes; consolidate authority, player identities and workload history explicitly before upgrading")
	}
	state := domain.State{Intents: map[string]domain.Intent{}, Commands: map[string]domain.Dispatch{}}
	if err := tx.QueryRow(`SELECT value FROM metadata WHERE id='serviceId'`).Scan(&state.ServiceID); err != nil {
		return err
	}
	authorityID := ""
	for key, node := range nodes {
		if key != node.ID {
			return fmt.Errorf("invalid legacy node identity")
		}
		authorityID = node.ID
		state.Authority = &domain.StoredAuthority{Authority: domain.Authority{ID: node.ID, Kind: "standalone", StateID: node.StateID, Enabled: node.Enabled}, TokenHash: node.TokenHash}
	}
	state.Accounts, err = load[domain.StoredAccount](ctx, tx, "accounts")
	if err != nil {
		return err
	}
	state.Sessions, err = load[domain.Session](ctx, tx, "sessions")
	if err != nil {
		return err
	}
	bindings, err := load[struct {
		AccountID string `json:"accountId"`
		NodeID    string `json:"nodeId"`
		UserID    string `json:"userId"`
	}](ctx, tx, "bindings")
	if err != nil {
		return err
	}
	for _, binding := range bindings {
		account, exists := state.Accounts[binding.AccountID]
		if !exists || binding.NodeID != authorityID || authorityID == "" || account.PlayerID != "" && account.PlayerID != binding.UserID {
			return fmt.Errorf("legacy player ownership requires explicit recovery")
		}
		account.PlayerID = binding.UserID
		state.Accounts[binding.AccountID] = account
	}
	for id, account := range state.Accounts {
		if account.PlayerID == "" {
			account.PlayerID, err = protocol.NewID()
			if err != nil {
				return err
			}
			state.Accounts[id] = account
		}
	}
	observations, err := load[domain.Observation](ctx, tx, "observations")
	if err != nil {
		return err
	}
	for id, observation := range observations {
		if id != authorityID || authorityID == "" {
			return fmt.Errorf("legacy observations refer to another authority")
		}
		state.Observation = observation
	}
	intents, err := load[struct {
		domain.Intent
		NodeID string `json:"nodeId"`
	}](ctx, tx, "intents")
	if err != nil {
		return err
	}
	for id, intent := range intents {
		account, exists := state.Accounts[intent.AccountID]
		if !exists || intent.NodeID != authorityID || authorityID == "" || account.PlayerID != intent.UserID {
			return fmt.Errorf("legacy workload ownership requires explicit recovery")
		}
		state.Intents[id] = intent.Intent
	}
	commands, err := load[struct {
		domain.Dispatch
		NodeID string `json:"nodeId"`
	}](ctx, tx, "commands")
	if err != nil {
		return err
	}
	for id, command := range commands {
		if command.NodeID != authorityID || authorityID == "" {
			return fmt.Errorf("legacy command refers to another authority")
		}
		state.Commands[id] = command.Dispatch
	}
	state.Requests, err = load[domain.Request](ctx, tx, "requests")
	if err != nil {
		return err
	}
	for id, request := range state.Requests {
		if strings.HasPrefix(request.Semantic, "play:") {
			var old struct {
				NodeID string
				Body   json.RawMessage
			}
			if err := json.Unmarshal([]byte(strings.TrimPrefix(request.Semantic, "play:")), &old); err != nil || len(old.Body) == 0 || old.NodeID != "" && old.NodeID != authorityID {
				return fmt.Errorf("invalid legacy HTTP request history")
			}
			request.Semantic = "play:" + string(old.Body)
			state.Requests[id] = request
		}
	}
	for _, table := range []string{"requests", "commands", "intents", "sessions", "bindings", "observations", "nodes", "accounts"} {
		if _, err := tx.Exec("DROP TABLE " + table); err != nil {
			return err
		}
	}
	if err := createSchema(tx); err != nil {
		return err
	}
	if err := save(ctx, tx, domain.State{}, state); err != nil {
		return err
	}
	_, err = tx.Exec(`UPDATE metadata SET value='2' WHERE id='schemaVersion'`)
	return err
}
