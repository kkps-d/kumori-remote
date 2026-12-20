package server

import (
	"context"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/coder/websocket"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
)

type streamerLink struct {
	closed     bool
	attachment *viewerSession
	conn       *websocket.Conn
	generation uint64
	pending    map[string]chan streamReply
	writes     chan struct{}
	terminals  map[string]string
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
		authority, ok := tokenAuthority(*s, bearerToken(r))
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
	if exists && !equalDigest(grant.TokenHash, domain.Digest(token)) {
		return fail(401, "streamer credential rejected")
	}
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
	previous := a.streamers[id]
	a.mu.Unlock()
	conn, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	conn.SetReadLimit(256 << 10)
	a.mu.Lock()
	// Authentication may change during the handshake; a newer accepted socket wins.
	state, err = a.repo.Read(r.Context())
	if err == nil {
		err = authorizeStreamer(state, id, token)
	}
	if err != nil || a.streamers[id] != nil && a.streamers[id] != previous {
		a.mu.Unlock()
		conn.CloseNow()
		return
	}
	a.streamerGeneration++
	link := &streamerLink{conn: conn, generation: a.streamerGeneration, pending: map[string]chan streamReply{}, writes: make(chan struct{}, 1), terminals: map[string]string{}}
	if old := a.streamers[id]; old != nil {
		a.endLinkViewers(old, "connectionLost")
		old.conn.CloseNow()
	}
	a.streamers[id] = link
	a.mu.Unlock()
	defer func() {
		a.mu.Lock()
		if a.streamers[id] == link {
			delete(a.streamers, id)
			a.endLinkViewers(link, "connectionLost")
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
			_, data, err := conn.Read(ctx)
			if err != nil {
				cancel()
				return
			}
			var reply streamReply
			if json.Unmarshal(data, &reply) != nil {
				cancel()
				return
			}
			a.mu.Lock()
			if a.streamers[id] == link {
				if reply.Event == "sessionEnded" && reply.SessionID != "" {
					reason := safeReason(reply.Reason)
					if viewer := a.viewers[reply.SessionID]; viewer != nil && viewer.link == link {
						viewer.end(reason)
					} else if link.attachment != nil {
						// Preserve a terminal event that races the HTTP offer commit.
						if len(link.terminals) >= 64 && link.terminals[reply.SessionID] == "" {
							cancel()
						} else if link.terminals[reply.SessionID] == "" {
							link.terminals[reply.SessionID] = reason
						}
					}
				} else if channel := link.pending[reply.RequestID]; channel != nil {
					delete(link.pending, reply.RequestID)
					channel <- reply
				}
			}
			a.mu.Unlock()
		}
	}()
	defer func() { cancel(); conn.CloseNow(); <-done }()
	go func() {
		ticker := time.NewTicker(15 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				pingCtx, stop := context.WithTimeout(ctx, 30*time.Second)
				err := conn.Ping(pingCtx)
				stop()
				if err != nil {
					cancel()
					return
				}
			}
		}
	}()
	var readFailureSince time.Time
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
			if !current {
				a.mu.Unlock()
				return
			}
			if err != nil {
				// Unknown storage state is not a revocation. Allow brief recovery,
				// but bound how long authorization can go unchecked.
				if readFailureSince.IsZero() {
					readFailureSince = time.Now()
				}
				a.mu.Unlock()
				if time.Since(readFailureSince) >= 5*time.Second {
					return
				}
				continue
			}
			readFailureSince = time.Time{}
			err = authorizeStreamer(state, id, token)
			a.reconcileViewers(state, link)
			a.mu.Unlock()
			if !current || err != nil {
				return
			}
		}
	}
}
