package server

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/coder/websocket"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
	"net/http"
	"strings"
	"time"
)

type lookupPending struct {
	ids  []string
	sent time.Time
}
type authorityLink struct {
	app          *App
	conn         *websocket.Conn
	id           string
	synced       bool
	waitingFresh bool
	sequence     uint64
	snapshot     *assembly
	syncStarted  time.Time
	lookups      map[string]lookupPending
	lookedUp     map[string]bool
	sent         map[string]time.Time
}
type incoming struct {
	message any
	size    int
	err     error
}

func tokenAuthority(state domain.State, token string) (domain.StoredAuthority, bool) {
	if len(token) != 64 || state.Authority == nil || !equalDigest(state.Authority.TokenHash, domain.Digest(token)) {
		return domain.StoredAuthority{}, false
	}
	return *state.Authority, true
}
func (a *App) connect(w http.ResponseWriter, r *http.Request) {
	if r.Header.Get("Origin") != "" && r.Header.Get("Origin") != a.config.Origin {
		failure(w, fail(403, "origin rejected"))
		return
	}
	header := r.Header.Get("Authorization")
	if !strings.HasPrefix(header, "Bearer ") {
		failure(w, fail(401, "execution authority credential required"))
		return
	}
	token := strings.TrimPrefix(header, "Bearer ")
	state, err := a.repo.Read(r.Context())
	if err != nil {
		failure(w, err)
		return
	}
	authority, ok := tokenAuthority(state, token)
	if !ok {
		failure(w, fail(401, "invalid execution authority credential"))
		return
	}
	if !authority.Enabled {
		failure(w, fail(403, "execution authority disabled"))
		return
	}
	supported := false
	for _, name := range strings.Split(r.Header.Get("Sec-WebSocket-Protocol"), ",") {
		if strings.TrimSpace(name) == protocol.Subprotocol {
			supported = true
		}
	}
	if !supported {
		failure(w, fail(426, "kumori.authority.v1 subprotocol required"))
		return
	}
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{Subprotocols: []string{protocol.Subprotocol}})
	if err != nil {
		return
	}
	defer conn.CloseNow()
	conn.SetReadLimit(protocol.MaxMessageBytes)
	helloCtx, cancel := context.WithTimeout(r.Context(), protocol.HelloTimeout)
	kind, data, err := conn.Read(helloCtx)
	cancel()
	if err != nil {
		return
	}
	message, err := protocol.Decode(data)
	hello, valid := message.(*protocol.Hello)
	if err != nil || kind != websocket.MessageText || !valid || hello.AuthorityID != authority.ID || hello.Kind != authority.Kind || hello.StateID != authority.StateID {
		_ = conn.Close(websocket.StatusPolicyViolation, "execution authority identity or hello rejected")
		return
	}
	id, err := protocol.NewID()
	if err != nil {
		return
	}
	link := &authorityLink{app: a, conn: conn, id: id, syncStarted: time.Now(), lookups: map[string]lookupPending{}, lookedUp: map[string]bool{}, sent: map[string]time.Time{}}
	a.mu.Lock()
	state, err = a.repo.Read(r.Context())
	current := state.Authority
	if err != nil || current == nil || !current.Enabled || current.TokenHash != domain.Digest(token) || current.StateID != hello.StateID || current.Kind != hello.Kind || current.ID != hello.AuthorityID {
		a.mu.Unlock()
		_ = conn.Close(websocket.StatusPolicyViolation, "enrollment changed")
		return
	}
	previous := a.link
	a.link = link
	a.mu.Unlock()
	if previous != nil {
		go previous.conn.Close(websocket.StatusCode(protocol.CloseSuperseded), "connection superseded")
	}
	defer func() {
		a.mu.Lock()
		if a.link == link {
			a.link = nil
		}
		a.mu.Unlock()
	}()
	if err := link.write(r.Context(), &protocol.Welcome{Header: protocol.Header{Type: "welcome", ConnectionID: id}, FrontDeskID: state.ServiceID}); err != nil {
		return
	}
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	incomingFrames := make(chan incoming, protocol.MaxPendingAdmissions)
	go func() {
		for {
			kind, data, err := conn.Read(ctx)
			var message any
			if err == nil {
				if kind != websocket.MessageText {
					err = badMessage("binary frames unsupported")
				} else {
					message, err = protocol.Decode(data)
					if err != nil {
						err = badMessage("invalid management JSON")
					}
				}
			}
			frame := incoming{message: message, size: len(data), err: err}
			select {
			case incomingFrames <- frame:
			case <-ctx.Done():
				return
			default:
				conn.CloseNow()
				return
			}
			if err != nil {
				return
			}
		}
	}()
	go func() {
		ticker := time.NewTicker(protocol.PingInterval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				pingCtx, cancel := context.WithTimeout(ctx, protocol.PongTimeout-protocol.PingInterval)
				err := conn.Ping(pingCtx)
				cancel()
				if err != nil {
					conn.CloseNow()
					return
				}
			}
		}
	}()
	ticker := time.NewTicker(200 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case frame := <-incomingFrames:
			if frame.err != nil {
				var violation *wireError
				if errors.As(frame.err, &violation) {
					_ = conn.Close(violation.code, violation.message)
				}
				return
			}
			if err := link.receive(ctx, frame.message, frame.size); err != nil {
				code := websocket.StatusInternalError
				var violation *wireError
				if errors.As(err, &violation) {
					code = violation.code
				}
				_ = conn.Close(code, "management state requires recovery")
				return
			}
		case <-ticker.C:
			a.mu.Lock()
			active := a.link == link
			timedOut := !link.synced && time.Since(link.syncStarted) > protocol.SnapshotTimeout || link.snapshot != nil && time.Since(link.snapshot.started) > protocol.SnapshotTimeout
			a.mu.Unlock()
			if !active {
				return
			}
			if timedOut {
				_ = conn.Close(websocket.StatusPolicyViolation, "synchronization deadline exceeded")
				return
			}
			if err := link.pump(ctx); err != nil {
				_ = conn.Close(websocket.StatusInternalError, "command recovery unavailable")
				return
			}
		}
	}
}
func (l *authorityLink) write(ctx context.Context, message any) error {
	data, err := protocol.Encode(message)
	if err != nil {
		return err
	}
	writeCtx, cancel := context.WithTimeout(ctx, protocol.WriteTimeout)
	defer cancel()
	return l.conn.Write(writeCtx, websocket.MessageText, data)
}
func connectionID(message any) string {
	switch value := message.(type) {
	case *protocol.SnapshotBegin:
		return value.ConnectionID
	case *protocol.SnapshotPage:
		return value.ConnectionID
	case *protocol.SnapshotEnd:
		return value.ConnectionID
	case *protocol.Update:
		return value.ConnectionID
	case *protocol.Result:
		return value.ConnectionID
	case *protocol.LookupResult:
		return value.ConnectionID
	default:
		return ""
	}
}

func (l *authorityLink) receive(ctx context.Context, message any, size int) (receiveErr error) {
	a := l.app
	a.mu.Lock()
	var reply any
	defer func() {
		a.mu.Unlock()
		// Replies belong to this socket generation; slow writes must not hold App.mu.
		if receiveErr == nil && reply != nil {
			receiveErr = l.write(ctx, reply)
		}
	}()
	if a.link != l {
		return badMessage("connection fenced")
	}
	if connectionID(message) != l.id {
		return badMessage("connection identity mismatch")
	}
	switch message := message.(type) {
	case *protocol.SnapshotBegin:
		if l.snapshot != nil || message.Sequence != l.sequence+1 {
			return badMessage("invalid snapshot sequence")
		}
		l.synced = false
		l.waitingFresh = false
		l.snapshot = beginSnapshot(message, size)
	case *protocol.SnapshotPage:
		if l.snapshot == nil {
			return badMessage("snapshot page without begin")
		}
		return l.snapshot.page(message, size)
	case *protocol.SnapshotEnd:
		if l.snapshot == nil {
			return badMessage("snapshot end without begin")
		}
		if err := l.snapshot.end(message, size); err != nil {
			return err
		}
		next := l.snapshot.observation
		var invalidObservation error
		err := a.repo.Transact(ctx, func(s *domain.State) error {
			if err := validateObservation(s.Observation, next, true); err != nil {
				invalidObservation = err
				markFault(s, err.Error())
				return nil
			}
			s.Observation = next
			reconcileIntents(s)
			return nil
		})
		if err != nil {
			return err
		}
		if invalidObservation != nil {
			// Persist the fault, then close instead of acknowledging rejected state.
			return badMessage("snapshot conflicts with retained observation")
		}
		l.sequence = message.Sequence
		l.snapshot = nil
		l.waitingFresh = true
		l.syncStarted = time.Now()
		identity := message.SnapshotIdentity
		identity.Type = "snapshot.ack"
		reply = &protocol.SnapshotAck{SnapshotIdentity: identity}
		return nil
	case *protocol.Update:
		if message.Sequence <= l.sequence {
			return nil
		}
		if l.snapshot != nil {
			return badMessage("state update arrived during snapshot transfer")
		}
		if !l.waitingFresh && !l.synced || message.Sequence != l.sequence+1 {
			l.sequence = message.Sequence
			l.synced = false
			l.waitingFresh = false
			l.syncStarted = time.Now()
			reply = &protocol.Resync{Header: protocol.Header{Type: "resync", ConnectionID: l.id}}
			return nil
		}

		inconsistent := false
		err := a.repo.Transact(ctx, func(s *domain.State) error {
			before := s.Observation
			data, _ := json.Marshal(before)
			var next domain.Observation
			_ = json.Unmarshal(data, &next)
			if err := updateObservation(&next, message); err != nil {
				inconsistent = true
				return nil
			}
			if err := validateObservation(before, next, false); err != nil {
				before.Fault = err.Error()
				s.Observation = before
				inconsistent = true
				return nil
			}
			s.Observation = next
			reconcileIntents(s)
			return nil
		})
		if err != nil {
			return err
		}
		if inconsistent {
			l.sequence = message.Sequence
			l.synced = false
			l.waitingFresh = false
			l.syncStarted = time.Now()
			reply = &protocol.Resync{Header: protocol.Header{Type: "resync", ConnectionID: l.id}}
			return nil
		}
		l.sequence = message.Sequence
		if message.Inventory != nil {
			l.synced = true
			l.waitingFresh = false
		}
	case *protocol.Result:
		err := a.repo.Transact(ctx, func(s *domain.State) error { return applyResult(s, *message) })
		if err == nil && message.Outcome != protocol.Unavailable {
			// This connection has resolved the dispatch; reconnects still verify history.
			l.lookedUp[message.CommandID] = true
		}
		return err
	case *protocol.LookupResult:
		pending, ok := l.lookups[message.RequestID]
		if !ok {
			return badMessage("unexpected lookup result")
		}
		if len(pending.ids) != len(message.Results) {
			return badMessage("lookup result count mismatch")
		}
		byID := map[string]protocol.LookupEntry{}
		for _, entry := range message.Results {
			byID[entry.CommandID] = entry
		}
		err := a.repo.Transact(ctx, func(s *domain.State) error {
			for _, id := range pending.ids {
				entry, ok := byID[id]
				if !ok {
					return badMessage("lookup missing requested ID")
				}
				command, ok := s.Commands[id]
				if !ok {
					return badMessage("lookup command missing")
				}
				if entry.Status == "unknown" {
					intent := s.Intents[command.IntentID]
					if command.Result != nil || intent.ActualWorkloadID != "" && command.Operation == protocol.Play {
						markFault(s, "previously accepted command missing from authority history")
						continue
					}
					if intent.Desired == "stopped" && command.Operation == protocol.Play {
						command.Finished = true
						s.Commands[id] = command
						intent.Status = "cancelled"
						s.Intents[intent.ID] = intent
					}
					continue
				}
				if entry.Result == nil {
					return badMessage("recorded lookup has no result")
				}
				if err := applyResult(s, *entry.Result); err != nil {
					return err
				}
			}
			return nil
		})
		if err != nil {
			return err
		}
		for _, id := range pending.ids {
			l.lookedUp[id] = true
		}
		delete(l.lookups, message.RequestID)
	default:
		return badMessage("unexpected authority message")
	}
	return nil
}

type wireError struct {
	code    websocket.StatusCode
	message string
}

func (e *wireError) Error() string { return e.message }
func badMessage(message string) error {
	return &wireError{code: websocket.StatusPolicyViolation, message: message}
}
func tooLarge(message string) error {
	return &wireError{code: websocket.StatusMessageTooBig, message: message}
}

func bearerToken(r *http.Request) string {
	value := r.Header.Get("Authorization")
	if !strings.HasPrefix(value, "Bearer ") {
		return ""
	}
	return strings.TrimPrefix(value, "Bearer ")
}
