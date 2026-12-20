package upstream

import (
	"bytes"
	"context"
	"errors"
	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
	"io"
	"net/http"
	"time"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
)

// Artwork uses an independent bounded HTTP exchange, never the command writer.
func (c *Client) publishArtwork(ctx context.Context, connection string) {
	uploaded := map[string]bool{}
	publish := func() {
		for _, id := range c.manager.CoverIDs() {
			if ctx.Err() != nil {
				return
			}
			if uploaded[id] {
				continue
			}
			requestCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
			data, err := c.manager.Artwork(requestCtx, id)
			if err == nil {
				endpoint, e := c.publicationURL("artwork", id)
				var request *http.Request
				if e == nil {
					request, e = http.NewRequestWithContext(requestCtx, "PUT", endpoint, bytes.NewReader(data))
				}
				if e == nil {
					token, e := ReadCredential(c.config.Upstream.CredentialFile)
					if e == nil {
						request.Header.Set("Authorization", "Bearer "+token)
						request.Header.Set("X-Kumori-Connection-Id", connection)
						client := c.publicationClient()
						response, e := client.Do(request)
						if e == nil {
							_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4096))
							response.Body.Close()
							uploaded[id] = response.StatusCode == 204 || permanentArtworkStatus(response.StatusCode)
						}
					}
				}
			}
			if errors.Is(err, agent.ErrInvalidArtwork) {
				uploaded[id] = true
			}
			cancel()
		}
	}
	publish()
	ticker := time.NewTicker(protocol.CatalogRefreshInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			publish()
		}
	}
}
