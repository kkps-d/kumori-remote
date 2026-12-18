package server

import (
	"context"
	"crypto/subtle"
	"encoding/hex"
	"net/http"
	"strings"
	"time"

	"github.com/coder/websocket"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
)

type streamerLink struct {
	conn       *websocket.Conn
	generation uint64
}

func validStreamerSecret(value string) bool {
	decoded, err := hex.DecodeString(value)
	return err == nil && len(decoded) == 32 && value == strings.ToLower(value)
}
func equalDigest(a, b string) bool { return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }
func (a *App) uploadStreamer(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !protocol.ValidID(id) {
		failure(w, fail(400, "invalid workload identity"))
		return
	}
	var body struct {
		TokenHash string `json:"tokenHash"`
	}
	if err := decode(w, r, &body); err != nil {
		failure(w, err)
		return
	}
	if !validStreamerSecret(body.TokenHash) {
		failure(w, fail(400, "invalid token digest"))
		return
	}
	a.mu.Lock()
	err := a.repo.Transact(r.Context(), func(s *domain.State) error {
		authority, ok := tokenAuthority(*s, strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "))
		if !ok || !authority.Enabled {
			return fail(401, "execution authority credential rejected")
		}
		connection := r.Header.Get("X-Kumori-Connection-Id")
		if a.link == nil || a.link.id != connection || !a.link.synced || a.link.snapshot != nil || s.Observation.ConnectionID != connection || !s.Observation.Inventory.Ready || s.Observation.Fault != "" || time.Since(s.Observation.InventoryReceived) > protocol.ReadinessMaxAge {
			return fail(409, "registration requires current synchronized observation")
		}
		workload, ok := s.Observation.Workloads[id]
		if !ok || domain.Terminal(workload.State) || workload.State == "stopping" || domain.StreamerStopped(*s, id) {
			return fail(409, "workload is not registerable")
		}
		old, exists := s.StreamerGrants[id]
		if exists && (old.Revoked || old.AuthorityID != authority.ID || old.StateID != authority.StateID || !compatibleWorkload(old.Workload, workload) || !equalDigest(old.TokenHash, body.TokenHash)) {
			return fail(409, "registration grant conflict")
		}
		if s.StreamerGrants == nil {
			s.StreamerGrants = map[string]domain.StreamerGrant{}
		}
		s.StreamerGrants[id] = domain.StreamerGrant{AuthorityID: authority.ID, StateID: authority.StateID, Workload: workload, TokenHash: body.TokenHash}
		return nil
	})
	a.mu.Unlock()
	if err != nil {
		failure(w, err)
		return
	}
	w.WriteHeader(204)
}
func authorizeStreamer(s domain.State, id, token string) error {
	if !validStreamerSecret(token) {
		return fail(401, "streamer credential rejected")
	}
	if s.Authority == nil || !s.Authority.Enabled {
		return fail(403, "execution authority disabled")
	}
	grant, exists := s.StreamerGrants[id]
	workload, observed := s.Observation.Workloads[id]
	if grant.Revoked || domain.StreamerStopped(s, id) || observed && s.Observation.Inventory.Ready && s.Observation.Fault == "" && (domain.Terminal(workload.State) || workload.State == "stopping") {
		return fail(410, "streamer registration revoked")
	}
	if !exists {
		if observed {
			return fail(503, "streamer grant pending")
		}
		for _, intent := range s.Intents {
			if (intent.RequestedWorkloadID == id || intent.ActualWorkloadID == id) && activeIntent(intent) {
				return fail(503, "streamer grant pending")
			}
		}
		return fail(404, "streamer workload not observed")
	}
	if !equalDigest(grant.TokenHash, domain.Digest(token)) {
		return fail(401, "streamer credential rejected")
	}
	if grant.AuthorityID != s.Authority.ID || grant.StateID != s.Authority.StateID || !observed || !compatibleWorkload(grant.Workload, workload) || s.Observation.Fault != "" {
		return fail(409, "workload observation conflicts with grant")
	}
	// Inventory loss/staleness alone says nothing about the running container.
	// The standalone authority reports ownership conflicts explicitly in its check.
	if !s.Observation.Inventory.Ready && s.Observation.Inventory.Reason == protocol.InventoryOwnershipConflictReason {
		return fail(409, "container ownership conflict")
	}
	return nil
}
func (a *App) connectStreamer(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	token := ""
	if strings.HasPrefix(r.Header.Get("Authorization"), "Bearer ") {
		token = strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	}
	a.mu.Lock()
	state, err := a.repo.Read(r.Context())
	if err == nil {
		err = authorizeStreamer(state, id, token)
	}
	if err != nil {
		a.mu.Unlock()
		failure(w, err)
		return
	}
	conn, err := websocket.Accept(w, r, nil)
	if err != nil {
		a.mu.Unlock()
		return
	}
	conn.SetReadLimit(1 << 20)
	a.streamerGeneration++
	link := &streamerLink{conn: conn, generation: a.streamerGeneration}
	if old := a.streamers[id]; old != nil {
		old.conn.CloseNow()
	}
	a.streamers[id] = link
	a.mu.Unlock()
	defer func() {
		a.mu.Lock()
		if a.streamers[id] == link {
			delete(a.streamers, id)
		}
		a.mu.Unlock()
		conn.CloseNow()
	}()
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	done := make(chan struct{})
	go func() {
		defer close(done)
		for {
			// Unsolicited frames cannot mutate receiver state before forwarding is implemented.
			if _, _, err := conn.Read(ctx); err != nil {
				cancel()
				return
			}
		}
	}()
	defer func() { cancel(); conn.CloseNow(); <-done }()
	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			a.mu.Lock()
			state, err := a.repo.Read(ctx)
			current := a.streamers[id] == link
			if err == nil {
				err = authorizeStreamer(state, id, token)
			}
			a.mu.Unlock()
			if !current || err != nil {
				return
			}
		}
	}
}
