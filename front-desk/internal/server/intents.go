package server

import (
	"encoding/json"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
	"net/http"
	"sort"
	"time"
)

func requestKey(r *http.Request) (string, error) {
	key := r.Header.Get("Idempotency-Key")
	if !protocol.ValidID(key) {
		return "", fail(400, "Idempotency-Key must be a stable identifier")
	}
	return domain.Digest(actor(r).Account.ID + ":" + key), nil
}
func semantic(operation string, value any) string {
	data, _ := json.Marshal(value)
	return operation + ":" + string(data)
}
func existingRequest(s *domain.State, key, payload string) (domain.Intent, bool, error) {
	old, ok := s.Requests[key]
	if !ok {
		return domain.Intent{}, false, nil
	}
	if old.Semantic != payload {
		return domain.Intent{}, true, fail(409, "idempotency key already used with another payload")
	}
	intent, ok := s.Intents[old.IntentID]
	if !ok {
		return domain.Intent{}, true, fail(409, "request history requires recovery")
	}
	return intent, true, nil
}

type playRequest struct {
	SoftwareID      string                     `json:"softwareId"`
	SoftwareVersion string                     `json:"softwareVersion"`
	CatalogRevision string                     `json:"catalogRevision"`
	Display         *protocol.DisplayOverrides `json:"display,omitempty"`
}

func (a *App) play(w http.ResponseWriter, r *http.Request) {
	var body struct {
		AccountID       string                     `json:"accountId,omitempty"`
		SoftwareID      string                     `json:"softwareId"`
		SoftwareVersion string                     `json:"softwareVersion"`
		CatalogRevision string                     `json:"catalogRevision"`
		Display         *protocol.DisplayOverrides `json:"display,omitempty"`
	}
	admin := isAdminRoute(r)
	if admin {
		if err := decode(w, r, &body); err != nil {
			failure(w, err)
			return
		}
	} else {
		var request playRequest
		if err := decode(w, r, &request); err != nil {
			failure(w, err)
			return
		}
		body.AccountID = actor(r).Account.ID
		body.SoftwareID = request.SoftwareID
		body.SoftwareVersion = request.SoftwareVersion
		body.CatalogRevision = request.CatalogRevision
		body.Display = request.Display
	}

	key, err := requestKey(r)
	if err != nil {
		failure(w, err)
		return
	}
	payload := semantic("play", body)
	var result domain.Intent
	err = a.mutate(r, admin, func(s *domain.State) error {
		if previous, ok, err := existingRequest(s, key, payload); ok || err != nil {
			result = previous
			return err
		}
		account, ok := s.Accounts[body.AccountID]
		if !ok || !account.Enabled {
			return fail(404, "account not found")
		}
		observation := s.Observation
		entry, exists := observation.Catalog[body.SoftwareID]
		if !exists {
			return fail(404, "game not found")
		}
		revision := observation.CatalogStatus.Revision
		if !admin {
			revision = gameRevision(*s, account, entry)
		}
		if body.CatalogRevision != revision || body.SoftwareVersion != entry.SoftwareVersion {
			return fail(409, "game catalog changed; refresh before launching")
		}
		if !a.gameAvailable(*s, account.PlayerID) {
			return fail(409, "game is currently unavailable")
		}

		if body.Display != nil {
			d := body.Display
			if d.Width != nil && (*d.Width < 320 || *d.Width > 16384) || d.Height != nil && (*d.Height < 240 || *d.Height > 16384) || d.FPS != nil && (*d.FPS < 1 || *d.FPS > 240) {
				return fail(400, "invalid display overrides")
			}
		}
		if !admin {
			// Check all owned activity before reusing an intent: admin or local
			// launches may have left more than one active game for this player.
			for _, intent := range s.Intents {
				if intent.UserID != account.PlayerID || !activeIntent(intent) {
					continue
				}
				if intent.Status == "pendingStop" || intent.Desired == "stopped" {
					return fail(409, "wait for your current game to finish stopping before starting another")
				}
				if intent.Status == "recoveryFault" || intent.SoftwareID != body.SoftwareID {
					return fail(409, "stop your current game before starting another")
				}
			}
			for _, workload := range observation.Workloads {
				if workload.UserID != account.PlayerID || domain.Terminal(workload.State) {
					continue
				}
				if workload.State == "stopping" {
					return fail(409, "wait for your current game to finish stopping before starting another")
				}
				if workload.SoftwareID != body.SoftwareID {
					return fail(409, "stop your current game before starting another")
				}
			}
		}
		for _, intent := range s.Intents {
			if intent.UserID == account.PlayerID && intent.SoftwareID == body.SoftwareID && activeIntent(intent) {
				result = intent
				s.Requests[key] = domain.Request{ActorID: actor(r).Account.ID, Semantic: payload, IntentID: intent.ID}
				return nil
			}
		}
		id, err := protocol.NewID()
		if err != nil {
			return err
		}
		commandID, err := protocol.NewID()
		if err != nil {
			return err
		}
		result = domain.Intent{ID: id, AccountID: account.ID, UserID: account.PlayerID, SoftwareID: body.SoftwareID, RequestedWorkloadID: id, Desired: "running", Status: "pending", Created: time.Now().UTC()}
		command := protocol.Command{CommandID: commandID, WorkloadID: id, UserID: account.PlayerID, SoftwareID: body.SoftwareID, SoftwareVersion: body.SoftwareVersion, CatalogRevision: observation.CatalogStatus.Revision, Display: body.Display, ExpiresAt: time.Now().UTC().Add(protocol.CommandValidity)}
		s.Intents[id] = result
		s.Commands[commandID] = domain.Dispatch{ID: commandID, IntentID: id, Operation: protocol.Play, Command: command}
		s.Requests[key] = domain.Request{ActorID: actor(r).Account.ID, Semantic: payload, IntentID: id}
		return nil
	})
	if err != nil {
		failure(w, err)
		return
	}
	a.respondIntent(w, r, result)
}
func (a *App) stop(w http.ResponseWriter, r *http.Request) {
	// Stop has no identity or wildcard parameters: its path names an intent or
	// an observed workload, and ownership is resolved against the account's deployment player identity.
	var body struct{}
	if err := decode(w, r, &body); err != nil {
		failure(w, err)
		return
	}
	key, err := requestKey(r)
	if err != nil {
		failure(w, err)
		return
	}
	admin := isAdminRoute(r)
	target := r.PathValue("id")
	payload := semantic("stop", target)
	var result domain.Intent
	err = a.mutate(r, admin, func(s *domain.State) error {
		if previous, ok, err := existingRequest(s, key, payload); ok || err != nil {
			result = previous
			return err
		}
		resolvedTarget := resolveWorkload(*s, target)
		intent, found := s.Intents[target]
		if !found {
			for _, candidate := range s.Intents {
				if candidate.ActualWorkloadID == resolvedTarget {
					intent = candidate
					found = true
					break
				}
			}
		}
		if !found {
			if workload, exists := s.Observation.Workloads[resolvedTarget]; exists {
				for _, account := range s.Accounts {
					if account.PlayerID == workload.UserID && (admin || account.ID == actor(r).Account.ID) {
						id, err := protocol.NewID()
						if err != nil {
							return err
						}
						intent = domain.Intent{ID: id, AccountID: account.ID, UserID: account.PlayerID, SoftwareID: workload.SoftwareID, RequestedWorkloadID: resolvedTarget, ActualWorkloadID: resolvedTarget, Created: time.Now().UTC(), Status: "accepted"}
						found = true
						break
					}
				}
			}
		}

		if !found || !admin && intent.AccountID != actor(r).Account.ID {
			return fail(404, "workload not found")
		}
		intent.Desired = "stopped"
		if intent.Status != "stopped" && intent.Status != "failed" && intent.Status != "cancelled" && intent.Status != "rejected" {
			intent.Status = "pendingStop"
		}
		s.Intents[intent.ID] = intent
		s.Requests[key] = domain.Request{ActorID: actor(r).Account.ID, Semantic: payload, IntentID: intent.ID}
		result = intent
		return nil
	})
	if err != nil {
		failure(w, err)
		return
	}
	a.respondIntent(w, r, result)
}
func (a *App) workloads(w http.ResponseWriter, r *http.Request) {
	state, err := a.repo.Read(r.Context())
	if err != nil {
		failure(w, err)
		return
	}
	intents := []domain.Intent{}
	for _, intent := range state.Intents {
		intents = append(intents, intent)
	}
	sort.Slice(intents, func(i, j int) bool { return intents[i].Created.Before(intents[j].Created) })
	type observed struct {
		Stale    bool              `json:"stale"`
		Workload protocol.Workload `json:"workload"`
	}
	workloads := []observed{}
	a.mu.Lock()
	for _, workload := range state.Observation.Workloads {
		workloads = append(workloads, observed{!a.observationReady(state.Observation), workload})
	}

	a.mu.Unlock()
	sort.Slice(workloads, func(i, j int) bool { return workloads[i].Workload.WorkloadID < workloads[j].Workload.WorkloadID })
	respond(w, 200, map[string]any{"intents": intents, "workloads": workloads})
}
