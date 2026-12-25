package server

import (
	"context"
	"net/http"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
)

type lobbyCall struct {
	context context.Context
	request protocol.LobbyRequest
	result  chan protocol.LobbyReply
}

type lobbyLink struct {
	authority *authorityLink
	calls     chan lobbyCall
	done      chan struct{}
}

// The optional lobby channel follows the life and identity of the existing
// management connection. It keeps networking operations off the Play/Stop writer.
func (a *App) connectLobbies(w http.ResponseWriter, r *http.Request) {
	token := bearerToken(r)
	id := r.Header.Get("X-Kumori-Connection-Id")
	valid := func(s domain.State) bool {
		authority, ok := tokenAuthority(s, token)
		return ok && authority.Enabled && authority.Kind == "standalone" &&
			a.link != nil && a.link.id == id && a.link.synced && a.link.snapshot == nil &&
			s.Observation.ConnectionID == id
	}
	a.mu.Lock()
	state, err := a.repo.Read(r.Context())
	allowed := err == nil && valid(state)
	a.mu.Unlock()
	if !allowed {
		failure(w, fail(403, "current standalone execution authority required"))
		return
	}
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{CompressionMode: websocket.CompressionDisabled})
	if err != nil {
		return
	}
	defer conn.CloseNow()
	conn.SetReadLimit(32 << 10)
	a.mu.Lock()
	state, err = a.repo.Read(r.Context())
	if err != nil || !valid(state) || a.lobby != nil && a.lobby.authority == a.link {
		a.mu.Unlock()
		return
	}
	link := &lobbyLink{authority: a.link, calls: make(chan lobbyCall, 8), done: make(chan struct{})}
	a.lobby = link
	a.mu.Unlock()
	defer func() {
		close(link.done)
		a.mu.Lock()
		if a.lobby == link {
			a.lobby = nil
		}
		a.mu.Unlock()
	}()
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	ctx, stop := context.WithCancel(r.Context())
	defer stop()
	replies := make(chan protocol.LobbyReply)
	go func() {
		defer close(replies)
		for {
			var reply protocol.LobbyReply
			if wsjson.Read(ctx, conn, &reply) != nil {
				return
			}
			select {
			case replies <- reply:
			case <-ctx.Done():
				return
			}
		}
	}()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			a.mu.Lock()
			current := a.link == link.authority
			a.mu.Unlock()
			if !current {
				return
			}
		case <-replies:
			// A closed channel or an unsolicited response invalidates this socket.
			return
		case call := <-link.calls:
			if call.context.Err() != nil {
				continue
			}
			a.mu.Lock()
			current := a.link == link.authority
			a.mu.Unlock()
			if !current {
				return
			}
			callCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
			err := wsjson.Write(callCtx, conn, call.request)
			if err != nil {
				cancel()
				return
			}
			select {
			case reply, ok := <-replies:
				cancel()
				if !ok {
					return
				}
				call.result <- reply
			case <-callCtx.Done():
				cancel()
				return
			}
		}
	}
}

func (a *App) lobbies(w http.ResponseWriter, r *http.Request) {
	action := r.PathValue("action")
	request := protocol.LobbyRequest{Action: action}
	if r.Method == http.MethodGet {
		request.Action = "list"
	} else {
		if action != "create" && action != "join" && action != "leave" {
			failure(w, fail(404, "Lobby action not found"))
			return
		}
		var body struct {
			Name     string `json:"name,omitempty"`
			Code     string `json:"code,omitempty"`
			Password string `json:"password,omitempty"`
		}
		if err := decode(w, r, &body); err != nil {
			failure(w, err)
			return
		}
		if len(body.Name) > 240 || len(body.Code) > 32 || len(body.Password) > 128 {
			failure(w, fail(400, "Invalid lobby name, code, or password"))
			return
		}
		request.Name, request.Code, request.Password = body.Name, body.Code, body.Password
	}

	call := lobbyCall{context: r.Context(), result: make(chan protocol.LobbyReply, 1)}
	a.mu.Lock()
	link := a.lobby
	state, err := a.repo.Read(r.Context())
	if err == nil {
		actor := actor(r)
		account, exists := state.Accounts[actor.Account.ID]
		session, signedIn := state.Sessions[actor.SessionHash]
		if !exists || !account.Enabled || !signedIn || session.AccountID != account.ID || !time.Now().Before(session.Expires) {
			err = fail(401, "sign in to continue")
		} else {
			request.PlayerID = account.PlayerID
		}
	}
	call.request = request
	var queued bool
	if err == nil && link != nil && a.link == link.authority && a.link.synced && a.link.snapshot == nil &&
		state.Observation.ConnectionID == a.link.id && state.Authority != nil && state.Authority.Enabled {
		select {
		case link.calls <- call:
			queued = true
		default:
			err = fail(503, "Lobby service is busy. Try again shortly.")
		}
	}
	a.mu.Unlock()
	if err != nil {
		failure(w, err)
		return
	}
	if !queued {
		if request.Action == "list" {
			respond(w, http.StatusOK, protocol.LobbyDirectory{Lobbies: []protocol.LobbySummary{}})
			return
		}
		failure(w, fail(503, "Lobby service is unavailable"))
		return
	}
	timeout := time.NewTimer(10 * time.Second)
	defer timeout.Stop()
	select {
	case <-r.Context().Done():
		return
	case <-link.done:
	case <-timeout.C:
	case reply := <-call.result:
		if reply.Status != 0 {
			switch reply.Status {
			case 400, 403, 404, 409, 429, 503:
				failure(w, fail(reply.Status, reply.Error))
			default:
				failure(w, fail(503, "Lobby service is unavailable"))
			}
			return
		}
		if member := reply.Directory.Membership; member != nil {
			usernames := map[string]string{}
			for _, account := range state.Accounts {
				if account.Enabled {
					usernames[account.PlayerID] = account.Username
				}
			}
			names := []string{}
			for _, id := range member.Members {
				if name := usernames[id]; name != "" {
					names = append(names, name)
				}
			}
			member.Members = names
		}
		respond(w, http.StatusOK, reply.Directory)
		return
	}
	failure(w, fail(503, "Lobby service did not respond. Refresh before retrying."))
}
