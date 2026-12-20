package server

import (
	"net/http"
	"time"

	"github.com/coder/websocket"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
)

type authorityView struct {
	Authority    *domain.Authority    `json:"authority"`
	Connected    bool                 `json:"connected"`
	Synchronized bool                 `json:"synchronized"`
	Ready        bool                 `json:"ready"`
	Observation  authorityObservation `json:"observation"`
}

// Execution details are operator-only; game entries have one deployment library.
type authorityObservation struct {
	ConnectionID      string                       `json:"connectionId"`
	Sequence          uint64                       `json:"sequence"`
	ObservedAt        time.Time                    `json:"observedAt"`
	InventoryReceived time.Time                    `json:"inventoryReceivedAt"`
	Inventory         protocol.Check               `json:"inventory"`
	Report            *protocol.Report             `json:"report"`
	CatalogStatus     protocol.CatalogStatus       `json:"catalogStatus"`
	Users             map[string]protocol.User     `json:"users"`
	Workloads         map[string]protocol.Workload `json:"workloads"`
	Fault             string                       `json:"recoveryFault,omitempty"`
}

func (a *App) observationReady(observation domain.Observation) bool {
	link := a.link
	return link != nil && link.synced && link.snapshot == nil && link.id == observation.ConnectionID && observation.Fault == "" && observation.Inventory.Ready && time.Since(observation.InventoryReceived) <= protocol.ReadinessMaxAge
}
func (a *App) ready(observation domain.Observation) bool {
	return a.observationReady(observation) && observation.CatalogStatus.Available && observation.CatalogStatus.ObservedAt != nil && time.Since(*observation.CatalogStatus.ObservedAt) <= protocol.CatalogMaxAge
}
func (a *App) authority(w http.ResponseWriter, r *http.Request) {
	state, err := a.repo.Read(r.Context())
	if err != nil {
		failure(w, err)
		return
	}
	observation := state.Observation
	view := authorityView{Observation: authorityObservation{ConnectionID: observation.ConnectionID, Sequence: observation.Sequence, ObservedAt: observation.ObservedAt, InventoryReceived: observation.InventoryReceived, Inventory: observation.Inventory, Report: observation.Report, CatalogStatus: observation.CatalogStatus, Users: observation.Users, Workloads: observation.Workloads, Fault: observation.Fault}}
	if state.Authority != nil {
		authority := state.Authority.Authority
		view.Authority = &authority
	}
	a.mu.Lock()
	view.Connected = a.link != nil
	if a.link != nil {
		view.Synchronized = a.link.synced
	}
	view.Ready = state.Authority != nil && state.Authority.Enabled && a.ready(observation)
	a.mu.Unlock()
	respond(w, 200, view)
}
func (a *App) enroll(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ID      string `json:"authorityId"`
		Kind    string `json:"kind"`
		StateID string `json:"stateId"`
	}
	if err := decode(w, r, &body); err != nil {
		failure(w, err)
		return
	}
	if !protocol.ValidID(body.ID) || !protocol.ValidID(body.StateID) || (body.Kind != "standalone" && body.Kind != "plexus") {
		failure(w, fail(400, "valid authorityId, stateId and kind (standalone or plexus) are required"))
		return
	}
	token, err := domain.Secret()
	if err != nil {
		failure(w, err)
		return
	}
	authority := domain.Authority{ID: body.ID, Kind: body.Kind, StateID: body.StateID, Enabled: true}
	err = a.mutate(r, true, func(s *domain.State) error {
		if s.Authority != nil {
			return fail(409, "an execution authority is already enrolled; replacement requires explicit recovery")
		}
		s.Authority = &domain.StoredAuthority{Authority: authority, TokenHash: domain.Digest(token)}
		return nil
	})
	if err != nil {
		failure(w, err)
		return
	}
	state, err := a.repo.Read(r.Context())
	if err != nil {
		failure(w, err)
		return
	}
	respond(w, 201, map[string]any{"authority": authority, "token": token, "frontDeskId": state.ServiceID})
}
func (a *App) disconnectAuthority() {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.link != nil {
		go a.link.conn.Close(websocket.StatusCode(protocol.CloseRevoked), "authorization revoked")
		a.link = nil
	}
}
func (a *App) updateAuthority(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Enabled *bool `json:"enabled"`
	}
	if err := decode(w, r, &body); err != nil {
		failure(w, err)
		return
	}
	if body.Enabled == nil {
		failure(w, fail(400, "provide enabled"))
		return
	}
	var result domain.Authority
	err := a.mutate(r, true, func(s *domain.State) error {
		if s.Authority == nil {
			return fail(404, "execution authority is not enrolled")
		}
		s.Authority.Enabled = *body.Enabled
		result = s.Authority.Authority
		return nil
	})
	if err != nil {
		failure(w, err)
		return
	}
	if !result.Enabled {
		a.disconnectAuthority()
	}
	respond(w, 200, result)
}
func (a *App) rotateToken(w http.ResponseWriter, r *http.Request) {
	token, err := domain.Secret()
	if err != nil {
		failure(w, err)
		return
	}
	err = a.mutate(r, true, func(s *domain.State) error {
		if s.Authority == nil {
			return fail(404, "execution authority is not enrolled")
		}
		s.Authority.TokenHash = domain.Digest(token)
		return nil
	})
	if err != nil {
		failure(w, err)
		return
	}
	a.disconnectAuthority()
	respond(w, 200, map[string]string{"token": token})
}
