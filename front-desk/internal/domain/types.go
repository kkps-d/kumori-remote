package domain

import (
	"context"
	"encoding/json"
	"errors"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"time"
)

type Account struct {
	ID       string `json:"accountId"`
	Username string `json:"username"`
	Role     string `json:"role"`
	Enabled  bool   `json:"enabled"`
}
type StoredAccount struct {
	ControllerLayout json.RawMessage `json:"controllerLayout,omitempty"`
	Account
	PasswordHash string `json:"passwordHash"`
	PlayerID     string `json:"playerId"`
}
type Session struct {
	AccountID string    `json:"accountId"`
	CSRF      string    `json:"csrf"`
	Expires   time.Time `json:"expiresAt"`
}
type Authority struct {
	ID      string `json:"authorityId"`
	Kind    string `json:"kind"`
	StateID string `json:"stateId"`
	Enabled bool   `json:"enabled"`
}
type StoredAuthority struct {
	Authority
	TokenHash string `json:"tokenHash"`
}
type Observation struct {
	ConnectionID      string                           `json:"connectionId"`
	Sequence          uint64                           `json:"sequence"`
	ObservedAt        time.Time                        `json:"observedAt"`
	InventoryReceived time.Time                        `json:"inventoryReceivedAt"`
	Inventory         protocol.Check                   `json:"inventory"`
	Report            *protocol.Report                 `json:"report"`
	CatalogStatus     protocol.CatalogStatus           `json:"catalogStatus"`
	Users             map[string]protocol.User         `json:"users"`
	Workloads         map[string]protocol.Workload     `json:"workloads"`
	Catalog           map[string]protocol.CatalogEntry `json:"catalog"`
	Fault             string                           `json:"recoveryFault,omitempty"`
}
type Intent struct {
	ID                  string    `json:"intentId"`
	AccountID           string    `json:"accountId"`
	UserID              string    `json:"userId"`
	SoftwareID          string    `json:"softwareId"`
	RequestedWorkloadID string    `json:"requestedWorkloadId"`
	ActualWorkloadID    string    `json:"actualWorkloadId,omitempty"`
	Desired             string    `json:"desired"`
	Status              string    `json:"status"`
	Created             time.Time `json:"createdAt"`
}
type Dispatch struct {
	RetryAfter time.Time          `json:"retryAfter,omitempty"`
	ID         string             `json:"commandId"`
	IntentID   string             `json:"intentId"`
	Operation  protocol.Operation `json:"operation"`
	Command    protocol.Command   `json:"command"`
	SentAt     time.Time          `json:"sentAt,omitempty"`
	Result     *protocol.Result   `json:"result,omitempty"`
	Finished   bool               `json:"finished"`
}
type Request struct {
	ActorID  string `json:"actorId"`
	Semantic string `json:"semantic"`
	IntentID string `json:"intentId"`
}
type State struct {
	StreamerGrants map[string]StreamerGrant
	ServiceID      string
	Accounts       map[string]StoredAccount
	Sessions       map[string]Session
	Authority      *StoredAuthority
	Observation    Observation
	Intents        map[string]Intent
	Commands       map[string]Dispatch
	Requests       map[string]Request
}

// Repository transactions expose business records, never SQL handles or dialects.
// The callback is committed atomically or has no visible effect.
type Artwork struct {
	Data        []byte
	ContentType string
	Digest      string
}

type Repository interface {
	Artwork(context.Context, string) (Artwork, error)
	PutArtwork(context.Context, string, Artwork, func(State) error) error
	Read(context.Context) (State, error)
	Transact(context.Context, func(*State) error) error
}

var ErrArtworkNotFound = errors.New("artwork not found")
