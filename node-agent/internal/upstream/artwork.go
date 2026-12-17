package upstream

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"strings"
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
				endpoint := strings.TrimSuffix(c.config.Upstream.URL, protocol.Endpoint) + "/api/v1/authority/artwork/" + id
				endpoint = strings.Replace(endpoint, "wss://", "https://", 1)
				endpoint = strings.Replace(endpoint, "ws://", "http://", 1)
				request, e := http.NewRequestWithContext(requestCtx, "PUT", endpoint, bytes.NewReader(data))
				if e == nil {
					token, e := ReadCredential(c.config.Upstream.CredentialFile)
					if e == nil {
						request.Header.Set("Authorization", "Bearer "+token)
						request.Header.Set("X-Kumori-Connection-Id", connection)
						client := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
						response, e := client.Do(request)
						if e == nil {
							_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4096))
							response.Body.Close()
							uploaded[id] = response.StatusCode == 204
						}
					}
				}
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
