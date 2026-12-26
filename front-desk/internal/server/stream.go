package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"strings"
	"time"

	"github.com/coder/websocket"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
)

type streamReply struct {
	RequestID         string `json:"requestId"`
	Status            int    `json:"status"`
	Body              string `json:"body"`
	SessionID         string `json:"sessionId"`
	RetryAfterSeconds *int   `json:"retryAfterSeconds"`
	Event             string `json:"event"`
	Reason            string `json:"reason"`
}
type viewerSession struct {
	id, workload, account, login string
	link                         *streamerLink
	reason                       string
	ended                        time.Time
	controller                   *controllerInvite
}

func safeReason(reason string) string {
	switch reason {
	case "replaced", "userDisconnected", "agentShutdown", "captureFailed", "connectionLost":
		return reason
	}
	return "connectionLost"
}
func (v *viewerSession) end(reason string) {
	if v.reason == "" {
		v.reason = safeReason(reason)
		v.ended = time.Now()
	}
}
func (a *App) endLinkViewers(link *streamerLink, reason string) {
	link.closed = true
	for _, viewer := range a.viewers {
		if viewer.link == link {
			viewer.end(reason)
		}
	}
	clear(link.terminals)
	for id, channel := range link.pending {
		channel <- streamReply{Status: 503}
		delete(link.pending, id)
	}
}

// All aliases resolve through the same durable intent mapping used for Stop.
func resolveWorkload(s domain.State, target string) string {
	if intent, ok := s.Intents[target]; ok {
		if intent.ActualWorkloadID != "" {
			return intent.ActualWorkloadID
		}
		return intent.RequestedWorkloadID
	}
	return target
}
func loginValid(s domain.State, p principal) bool {
	session, ok := s.Sessions[p.SessionHash]
	account, exists := s.Accounts[p.Account.ID]
	return ok && exists && account.Enabled && session.AccountID == account.ID && time.Now().Before(session.Expires)
}
func (a *App) streamOwner(s domain.State, p principal, id string) error {
	if !loginValid(s, p) {
		return fail(401, "sign in to continue")
	}
	account := s.Accounts[p.Account.ID]
	workload, ok := s.Observation.Workloads[id]
	if !ok || workload.UserID != account.PlayerID {
		return fail(404, "workload not found")
	}
	return nil
}
func (a *App) streamReady(s domain.State, id string) string {
	if a.turn == nil {
		return "Playback is unavailable. Contact the operator."
	}
	if s.Authority == nil || !s.Authority.Enabled || !a.observationReady(s.Observation) {
		return "Waiting for current game management."
	}
	workload := s.Observation.Workloads[id]
	if workload.State != "running" || domain.StreamerStopped(s, id) {
		return "Game is not ready for playback."
	}
	grant, ok := s.StreamerGrants[id]
	if !ok || grant.Revoked || grant.AuthorityID != s.Authority.ID || grant.StateID != s.Authority.StateID || !compatibleWorkload(grant.Workload, workload) || a.streamers[id] == nil {
		return "Waiting for the game's streamer."
	}
	return ""
}
func (a *App) reconcileViewers(s domain.State, link *streamerLink) {
	if pending := link.attachment; pending != nil {
		p := principal{Account: domain.Account{ID: pending.account}, SessionHash: pending.login}
		if a.streamOwner(s, p, pending.workload) != nil || s.Authority == nil || !s.Authority.Enabled || domain.StreamerStopped(s, pending.workload) {
			link.conn.CloseNow()
		}
	}
	for id, v := range a.viewers {
		if !v.ended.IsZero() {
			if time.Since(v.ended) > 60*time.Second {
				delete(a.viewers, id)
			}
			continue
		}
		if v.link != link {
			continue
		}
		p := principal{Account: domain.Account{ID: v.account}, SessionHash: v.login}
		// Management staleness preserves media. Explicit Stop/auth loss ends control.
		if a.streamOwner(s, p, v.workload) != nil || s.Authority == nil || !s.Authority.Enabled || domain.StreamerStopped(s, v.workload) {
			v.end("userDisconnected")
			go func(id string) {
				_, _ = a.streamRequest(context.Background(), link, map[string]any{"operation": "stop", "sessionId": id})
			}(id)
		}
	}
}
func (a *App) streamRequest(ctx context.Context, link *streamerLink, request map[string]any) (streamReply, error) {
	offer := request["operation"] == "offer"
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	id, err := protocol.NewID()
	if err != nil {
		return streamReply{}, err
	}
	channel := make(chan streamReply, 1)
	a.mu.Lock()
	if link.closed || len(link.pending) >= 16 {
		a.mu.Unlock()
		return streamReply{}, fail(503, "streamer is busy")
	}
	link.pending[id] = channel
	a.mu.Unlock()
	defer func() { a.mu.Lock(); delete(link.pending, id); a.mu.Unlock() }()
	request["requestId"] = id
	data, err := json.Marshal(request)
	if err != nil || len(data) > 256<<10 {
		return streamReply{}, fail(400, "signaling request too large")
	}
	select {
	case link.writes <- struct{}{}:
	case <-ctx.Done():
		if offer {
			link.conn.CloseNow()
		}
		return streamReply{}, fail(503, "streamer request cancelled")
	}
	writeCtx, stop := context.WithTimeout(context.Background(), 5*time.Second)
	err = link.conn.Write(writeCtx, websocket.MessageText, data)
	stop()
	<-link.writes
	if err != nil {
		link.conn.CloseNow()
		return streamReply{}, fail(503, "streamer disconnected")
	}
	select {
	case reply := <-channel:
		return reply, nil
	case <-ctx.Done():
		// Only setup cancellation needs to fence a late session. Read observers may leave media running.
		if offer {
			link.conn.CloseNow()
		}
		return streamReply{}, fail(503, "streamer request cancelled")
	}
}
func terminalInfo(v *viewerSession) map[string]string {
	return map[string]string{"sessionId": v.id, "state": "ended", "reason": v.reason}
}
func (a *App) stream(w http.ResponseWriter, r *http.Request) {
	// Signaling permits 30s upstream work; the ordinary 15s server deadline is too short.
	controller := http.NewResponseController(w)
	if err := controller.SetWriteDeadline(time.Now().Add(45 * time.Second)); err != nil && !errors.Is(err, http.ErrNotSupported) {
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	if origin := r.Header.Get("Origin"); origin != "" && origin != a.config.Origin {
		failure(w, fail(403, "origin rejected"))
		return
	}
	p := actor(r)
	a.mu.Lock()
	s, err := a.repo.Read(r.Context())
	id := resolveWorkload(s, r.PathValue("id"))
	if err == nil && r.PathValue("sessionId") == "" {
		err = a.streamOwner(s, p, id)
	}
	if err != nil {
		a.mu.Unlock()
		failure(w, err)
		return
	}
	sessionID := r.PathValue("sessionId")
	link := a.streamers[id]
	var viewer *viewerSession
	if sessionID != "" {
		viewer = a.viewers[sessionID]
		if !loginValid(s, p) || viewer == nil || viewer.workload != id || viewer.account != p.Account.ID || viewer.login != p.SessionHash || !viewer.ended.IsZero() && time.Since(viewer.ended) > 60*time.Second {
			a.mu.Unlock()
			failure(w, fail(404, "viewer session not found"))
			return
		}
		link = viewer.link
	} else {
		reason := a.streamReady(s, id)
		if strings.HasSuffix(r.URL.Path, "/status") {
			a.mu.Unlock()
			respond(w, 200, map[string]any{"ready": reason == "", "reason": reason})
			return
		}
		if reason != "" {
			a.mu.Unlock()
			failure(w, fail(503, reason))
			return
		}
	}
	if viewer != nil && viewer.reason != "" && !strings.HasSuffix(r.URL.Path, "/events") {
		info := terminalInfo(viewer)
		a.mu.Unlock()
		if r.Method == "GET" && !strings.HasSuffix(r.URL.Path, "/stats") {
			respond(w, 200, info)
		} else {
			failure(w, fail(404, "viewer session ended"))
		}
		return
	}
	a.mu.Unlock()
	if strings.HasSuffix(r.URL.Path, "/events") {
		a.streamEvents(w, r, viewer)
		return
	}
	if strings.HasSuffix(r.URL.Path, "/ice") {
		ice, err := a.turn.credentials()
		if err != nil {
			failure(w, err)
			return
		}
		respond(w, 200, map[string]any{"iceServers": []iceServer{ice}, "iceTransportPolicy": "relay"})
		return
	}
	request := map[string]any{"sessionId": sessionID}
	offer := strings.HasSuffix(r.URL.Path, "/offer")
	switch {
	case offer:
		kind, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if kind != "application/sdp" {
			failure(w, fail(415, "use application/sdp"))
			return
		}
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 128<<10))
		if err != nil {
			failure(w, fail(400, "invalid SDP request"))
			return
		}
		turn, err := a.turn.agentURL()
		if err != nil {
			failure(w, err)
			return
		}
		request = map[string]any{"operation": "offer", "sdp": string(body), "turnUrl": turn}
	case r.Method == "DELETE":
		request["operation"] = "stop"
	case r.Method == "PATCH":
		var settings map[string]any
		if err := decode(w, r, &settings); err != nil {
			failure(w, err)
			return
		}
		request["operation"] = "update"
		request["settings"] = settings
	case strings.HasSuffix(r.URL.Path, "/stats"):
		request["operation"] = "stats"
	default:
		request["operation"] = "info"
	}
	if offer {
		a.mu.Lock()
		state, checkErr := a.repo.Read(r.Context())
		if checkErr == nil {
			checkErr = a.streamOwner(state, p, id)
		}
		if checkErr == nil && (a.streamers[id] != link || a.streamReady(state, id) != "" || link.attachment != nil) {
			checkErr = fail(409, "playback attachment changed or is busy")
		}
		if checkErr != nil {
			a.mu.Unlock()
			failure(w, checkErr)
			return
		}
		pending := &viewerSession{workload: id, account: p.Account.ID, login: p.SessionHash, link: link}
		link.attachment = pending
		a.mu.Unlock()
		defer func() {
			a.mu.Lock()
			if link.attachment == pending {
				link.attachment = nil
			}
			a.mu.Unlock()
		}()
	}
	reply, err := a.streamRequest(r.Context(), link, request)
	if err != nil {
		failure(w, err)
		return
	}
	a.mu.Lock()
	s, err = a.repo.Read(r.Context())
	if err == nil && offer {
		err = a.streamOwner(s, p, id)
	}
	if err == nil && !loginValid(s, p) {
		err = fail(401, "sign in to continue")
	}
	if err == nil && offer && (a.streamers[id] != link || a.streamReady(s, id) != "") {
		err = fail(409, "playback authorization changed")
	}
	if err != nil {
		a.mu.Unlock()
		if reply.SessionID != "" {
			go func() {
				_, _ = a.streamRequest(context.Background(), link, map[string]any{"operation": "stop", "sessionId": reply.SessionID})
			}()
		}
		failure(w, err)
		return
	}
	if offer && reply.Status == 201 && (!protocol.ValidID(reply.SessionID) || a.viewers[reply.SessionID] != nil) {
		a.mu.Unlock()
		link.conn.CloseNow()
		failure(w, fail(502, "invalid viewer session identity"))
		return
	}
	if offer && reply.Status == 201 {
		for _, old := range a.viewers {
			if old.workload == id {
				old.end("replaced")
			}
		}
		viewer = &viewerSession{id: reply.SessionID, workload: id, account: p.Account.ID, login: p.SessionHash, link: link}
		if reason := link.terminals[viewer.id]; reason != "" {
			viewer.end(reason)
		}
		delete(link.terminals, viewer.id)
		a.viewers[viewer.id] = viewer
		w.Header().Set("Location", "/api/v1/workloads/"+r.PathValue("id")+"/stream/sessions/"+viewer.id)
	}
	if viewer != nil && r.Method == "DELETE" && reply.Status == 204 {
		viewer.end("userDisconnected")
	}
	if viewer != nil && viewer.reason != "" && r.Method == "GET" && !strings.HasSuffix(r.URL.Path, "/stats") {
		info := terminalInfo(viewer)
		a.mu.Unlock()
		respond(w, 200, info)
		return
	}
	a.mu.Unlock()
	if reply.Status < 200 || reply.Status > 599 {
		failure(w, fail(502, "invalid streamer response"))
		return
	}
	if reply.Status >= 400 {
		if reply.Status == 503 && reply.RetryAfterSeconds != nil && *reply.RetryAfterSeconds == 1 {
			w.Header().Set("Retry-After", "1")
		}
		failure(w, fail(reply.Status, "stream request unavailable"))
		return
	}
	if offer {
		w.Header().Set("Content-Type", "application/sdp")
	} else {
		w.Header().Set("Content-Type", "application/json")
	}
	w.WriteHeader(reply.Status)
	_, _ = io.WriteString(w, reply.Body)
}
func (a *App) streamEvents(w http.ResponseWriter, r *http.Request, v *viewerSession) {
	controller := http.NewResponseController(w)
	if err := controller.SetWriteDeadline(time.Time{}); err != nil && !errors.Is(err, http.ErrNotSupported) {
		failure(w, fail(500, "events unavailable"))
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.WriteHeader(200)
	if err := writeStreamEvent(w, controller, ""); err != nil {
		return
	}
	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()
	heartbeat := time.NewTicker(15 * time.Second)
	defer heartbeat.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case <-heartbeat.C:
			if err := writeStreamEvent(w, controller, ": keepalive\n\n"); err != nil {
				return
			}
		case <-ticker.C:
			a.mu.Lock()
			s, err := a.repo.Read(r.Context())
			valid := err == nil && loginValid(s, actor(r))
			reason := v.reason
			a.mu.Unlock()
			if !valid {
				return
			}
			if reason != "" {
				data, _ := json.Marshal(map[string]string{"sessionId": v.id, "reason": reason})
				_ = writeStreamEvent(w, controller, fmt.Sprintf("event: sessionEnded\ndata: %s\n\n", data))
				return
			}
		}
	}
}

// Bound slow writes without imposing a lifetime deadline on an idle event stream.
func writeStreamEvent(w http.ResponseWriter, controller *http.ResponseController, event string) error {
	if err := controller.SetWriteDeadline(time.Now().Add(10 * time.Second)); err != nil && !errors.Is(err, http.ErrNotSupported) {
		return err
	}
	if _, err := io.WriteString(w, event); err != nil {
		return err
	}
	if err := controller.Flush(); err != nil {
		return err
	}
	if err := controller.SetWriteDeadline(time.Time{}); err != nil && !errors.Is(err, http.ErrNotSupported) {
		return err
	}
	return nil
}
