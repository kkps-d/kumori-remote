package upstream

import (
	"context"
	"net/http"
	"net/url"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
)

func (c *Client) publishLobbies(ctx context.Context, connectionID string) {
	endpoint, err := url.Parse(c.config.Upstream.URL)
	if err != nil {
		return
	}
	endpoint.Path = protocol.LobbyEndpoint
	for ctx.Err() == nil {
		c.serveLobbies(ctx, connectionID, endpoint.String())
		timer := time.NewTimer(2 * time.Second)
		select {
		case <-ctx.Done():
			timer.Stop()
			return
		case <-timer.C:
		}
	}
}

func (c *Client) serveLobbies(ctx context.Context, connectionID, endpoint string) {
	token, err := ReadCredential(c.config.Upstream.CredentialFile)
	if err != nil {
		return
	}
	dialCtx, cancel := context.WithTimeout(ctx, protocol.HelloTimeout)
	conn, _, err := websocket.Dial(dialCtx, endpoint, &websocket.DialOptions{
		HTTPClient:      c.publicationClient(),
		HTTPHeader:      http.Header{"Authorization": {"Bearer " + token}, "X-Kumori-Connection-Id": {connectionID}},
		CompressionMode: websocket.CompressionDisabled,
	})
	cancel()
	if err != nil {
		return
	}
	defer conn.CloseNow()
	conn.SetReadLimit(2048)
	for {
		var request protocol.LobbyRequest
		if err := wsjson.Read(ctx, conn, &request); err != nil {
			return
		}
		reply := c.manager.LobbyRequest(ctx, request)
		writeCtx, stop := context.WithTimeout(ctx, protocol.WriteTimeout)
		err := wsjson.Write(writeCtx, conn, reply)
		stop()
		if err != nil {
			return
		}
	}
}
