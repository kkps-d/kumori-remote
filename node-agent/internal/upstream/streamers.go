package upstream

import (
	"context"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"io"
	"net/http"
	"strings"
	"time"
)

// Registration retries independently of management command/result delivery.
func (c *Client) publishStreamers(ctx context.Context, connection string) {
	publish := func() {
		for id, digest := range c.manager.StreamerHashes() {
			requestCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
			endpoint := strings.TrimSuffix(c.config.Upstream.URL, protocol.Endpoint) + "/api/v1/authority/streamers/" + id
			endpoint = strings.Replace(strings.Replace(endpoint, "wss://", "https://", 1), "ws://", "http://", 1)
			request, err := http.NewRequestWithContext(requestCtx, "PUT", endpoint, strings.NewReader(`{"tokenHash":"`+digest+`"}`))
			if err == nil {
				token, err := ReadCredential(c.config.Upstream.CredentialFile)
				if err == nil {
					request.Header.Set("Authorization", "Bearer "+token)
					request.Header.Set("X-Kumori-Connection-Id", connection)
					request.Header.Set("Content-Type", "application/json")
					client := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
					response, err := client.Do(request)
					if err == nil {
						io.Copy(io.Discard, io.LimitReader(response.Body, 4096))
						response.Body.Close()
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
