package server

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
)

func TestLobbiesUseAuthenticatedPlayerIdentityAndCurrentAuthority(t *testing.T) {
	f := setup(t)
	f.account(t, "alice", "alice-profile")
	player := newBrowser(t, f.http.URL, "alice")
	token := f.enroll(t)
	authority := startAuthority(t, f, token, f.directory+"/authority.json")
	eventually(t, f.ready)

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	endpoint := "ws" + strings.TrimPrefix(f.http.URL, "http") + protocol.LobbyEndpoint
	headers := http.Header{"Authorization": {"Bearer " + token}, "X-Kumori-Connection-Id": {"old-connection"}}
	if stale, response, err := websocket.Dial(ctx, endpoint, &websocket.DialOptions{HTTPHeader: headers}); err == nil {
		stale.CloseNow()
		t.Fatal("accepted a lobby socket for an old management connection")
	} else if response == nil || response.StatusCode != 403 {
		t.Fatalf("unexpected old connection failure: %v", err)
	}
	headers.Set("X-Kumori-Connection-Id", authority.id)
	conn, _, err := websocket.Dial(ctx, endpoint, &websocket.DialOptions{HTTPHeader: headers})
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	eventually(t, func() bool {
		f.app.mu.Lock()
		defer f.app.mu.Unlock()
		return f.app.lobby != nil
	})

	result := make(chan error, 1)
	go func() {
		var request protocol.LobbyRequest
		if err := wsjson.Read(ctx, conn, &request); err != nil {
			result <- err
			return
		}
		if request.Action != "create" || request.PlayerID != "alice-profile" || request.Name != "Birchwood" {
			result <- fail(400, "unexpected forwarded lobby request")
			return
		}
		result <- wsjson.Write(ctx, conn, protocol.LobbyReply{Directory: protocol.LobbyDirectory{
			Enabled: true, Lobbies: []protocol.LobbySummary{},
			Membership: &protocol.LobbyMembership{Members: []string{"alice-profile"}},
		}})
	}()
	player.expect(t, "POST", "/api/v1/lobbies/create", "", map[string]string{"name": "Birchwood", "playerId": "forged-id"}, 400)
	data := player.expect(t, "POST", "/api/v1/lobbies/create", "", map[string]string{"name": "Birchwood"}, 200)
	if err := <-result; err != nil {
		t.Fatal(err)
	}
	var directory protocol.LobbyDirectory
	if err := json.Unmarshal(data, &directory); err != nil || directory.Membership == nil ||
		len(directory.Membership.Members) != 1 || directory.Membership.Members[0] != "alice" {
		t.Fatalf("unexpected player projection: %s", data)
	}
}
