package server

import (
	"context"
	"io"
	"mime"
	"net/http"
	"time"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
)

const controllerInviteLifetime = 2 * time.Minute

type controllerInvite struct {
	digest, id string
	expires    time.Time
	redeemed   bool
	offered    bool
}

// Caller holds a.mu. The phone inherits only the current viewer's controller access.
func (a *App) controllerViewer(s domain.State, sessionID string) *viewerSession {
	v := a.viewers[sessionID]
	if v == nil || v.reason != "" || v.link.closed || a.streamers[v.workload] != v.link ||
		s.Authority == nil || !s.Authority.Enabled || domain.StreamerStopped(s, v.workload) {
		return nil
	}
	p := principal{Account: domain.Account{ID: v.account}, SessionHash: v.login}
	if a.streamOwner(s, p, v.workload) != nil {
		return nil
	}
	return v
}

func (a *App) manageController(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	p := actor(r)
	a.mu.Lock()
	state, err := a.repo.Read(r.Context())
	if err != nil {
		a.mu.Unlock()
		failure(w, err)
		return
	}
	viewer := a.controllerViewer(state, r.PathValue("sessionId"))
	if viewer == nil || viewer.workload != resolveWorkload(state, r.PathValue("id")) ||
		viewer.account != p.Account.ID || viewer.login != p.SessionHash {
		a.mu.Unlock()
		failure(w, fail(404, "viewer session not found"))
		return
	}
	if r.Method == http.MethodPost && a.streamReady(state, viewer.workload) != "" {
		a.mu.Unlock()
		failure(w, fail(503, "controller pairing is unavailable"))
		return
	}
	previous := viewer.controller
	var token string
	if r.Method == http.MethodPost {
		token, err = protocol.NewID()
		if err == nil {
			var id string
			id, err = protocol.NewID()
			if err == nil {
				viewer.controller = &controllerInvite{
					digest: domain.Digest(token), id: id, expires: time.Now().Add(controllerInviteLifetime),
				}
			}
		}
	} else {
		viewer.controller = nil
	}
	replacement := viewer.controller
	a.mu.Unlock()
	if err != nil {
		failure(w, err)
		return
	}
	if previous != nil && previous.offered {
		_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(45 * time.Second))
		if err := a.stopController(context.WithoutCancel(r.Context()), viewer, previous.id); err != nil {
			a.mu.Lock()
			if viewer.reason == "" && viewer.controller == replacement {
				viewer.controller = previous
			}
			a.mu.Unlock()
			failure(w, err)
			return
		}
	}
	if r.Method == http.MethodDelete {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	respond(w, http.StatusCreated, map[string]string{"token": token})
}

func (a *App) stopController(ctx context.Context, viewer *viewerSession, id string) error {
	reply, err := a.streamRequest(ctx, viewer.link, map[string]any{
		"operation": "controllerStop", "sessionId": viewer.id, "controllerId": id,
	})
	if err != nil {
		return err
	}
	if reply.Status != http.StatusNoContent {
		return fail(503, "could not disconnect the phone controller")
	}
	return nil
}

func (a *App) phoneController(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if origin := r.Header.Get("Origin"); origin != "" && origin != a.config.Origin {
		failure(w, fail(403, "origin rejected"))
		return
	}
	token := bearerToken(r)
	if !validControllerToken(token) || a.turn == nil {
		failure(w, fail(404, "pairing link is invalid or expired"))
		return
	}
	offer := r.PathValue("action") == "offer"
	var sdp []byte
	if offer {
		kind, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if kind != "application/sdp" {
			failure(w, fail(415, "use application/sdp"))
			return
		}
		var err error
		sdp, err = io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<10))
		if err != nil {
			failure(w, fail(400, "invalid controller SDP"))
			return
		}
	}

	a.mu.Lock()
	state, err := a.repo.Read(r.Context())
	if err != nil {
		a.mu.Unlock()
		failure(w, err)
		return
	}
	viewer := a.controllerViewer(state, r.PathValue("sessionId"))
	if viewer == nil || viewer.controller == nil || viewer.controller.offered ||
		viewer.controller.redeemed != offer || time.Now().After(viewer.controller.expires) ||
		!equalDigest(viewer.controller.digest, domain.Digest(token)) {
		a.mu.Unlock()
		failure(w, fail(404, "pairing link is invalid, expired or used"))
		return
	}
	if reason := a.streamReady(state, viewer.workload); reason != "" {
		a.mu.Unlock()
		failure(w, fail(503, reason))
		return
	}
	invite := viewer.controller
	if !offer {
		ice, err := a.turn.credentials()
		if err != nil {
			a.mu.Unlock()
			failure(w, err)
			return
		}
		invite.redeemed = true
		layout := state.Accounts[viewer.account].ControllerLayout
		a.mu.Unlock()
		respond(w, 200, map[string]any{
			"iceServers": []iceServer{ice}, "iceTransportPolicy": "relay", "layout": layout,
		})
		return
	}
	invite.offered = true
	a.mu.Unlock()

	turn, err := a.turn.agentURL()
	if err != nil {
		failure(w, err)
		return
	}
	_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(45 * time.Second))
	// Learn the outcome even if the phone leaves during setup, so a late success can be stopped by ID.
	reply, err := a.streamRequest(context.WithoutCancel(r.Context()), viewer.link, map[string]any{
		"operation": "controllerOffer", "sessionId": viewer.id, "controllerId": invite.id,
		"sdp": string(sdp), "turnUrl": turn,
	})
	a.mu.Lock()
	state, readErr := a.repo.Read(context.WithoutCancel(r.Context()))
	valid := readErr == nil && r.Context().Err() == nil &&
		a.controllerViewer(state, viewer.id) == viewer && viewer.controller == invite
	a.mu.Unlock()
	if !valid || err != nil {
		_ = a.stopController(context.Background(), viewer, invite.id)
		failure(w, fail(409, "controller authorization changed or setup failed"))
		return
	}
	if reply.Status != http.StatusCreated {
		status := http.StatusServiceUnavailable
		if reply.Status == 400 || reply.Status == 404 || reply.Status == 409 {
			status = reply.Status
		}
		failure(w, fail(status, "could not connect the phone controller"))
		return
	}
	w.Header().Set("Content-Type", "application/sdp")
	w.WriteHeader(http.StatusCreated)
	_, _ = io.WriteString(w, reply.Body)
}

func validControllerToken(token string) bool {
	if len(token) != 32 {
		return false
	}
	for _, c := range token {
		if (c < '0' || c > '9') && (c < 'a' || c > 'f') {
			return false
		}
	}
	return true
}
