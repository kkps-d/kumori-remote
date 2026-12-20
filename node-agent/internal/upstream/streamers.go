package upstream

import (
	"context"
	"io"
	"net/http"
	"strings"
	"time"
)

// Registration retries independently of management command/result delivery.
func (c *Client) publishStreamers(ctx context.Context, connection string) {
	published := map[string]string{}
	publish := func() {
		for id, digest := range c.manager.StreamerHashes() {
			if published[id] == digest {
				continue
			}
			requestCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
			endpoint, err := c.publicationURL("streamers", id)
			var request *http.Request
			if err == nil {
				request, err = http.NewRequestWithContext(requestCtx, "PUT", endpoint, strings.NewReader(`{"tokenHash":"`+digest+`"}`))
			}
			if err == nil {
				token, err := ReadCredential(c.config.Upstream.CredentialFile)
				if err == nil {
					request.Header.Set("Authorization", "Bearer "+token)
					request.Header.Set("X-Kumori-Connection-Id", connection)
					request.Header.Set("Content-Type", "application/json")
					client := c.publicationClient()
					response, err := client.Do(request)
					if err == nil {
						io.Copy(io.Discard, io.LimitReader(response.Body, 4096))
						response.Body.Close()
						if response.StatusCode == http.StatusNoContent {
							published[id] = digest
						}
					}
				}
			}
			cancel()
			if ctx.Err() != nil {
				return
			}
		}
	}
	publish()
	ticker := time.NewTicker(time.Second)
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
