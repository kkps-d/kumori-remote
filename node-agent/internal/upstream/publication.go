package upstream

import (
	"fmt"
	"net/http"
	"net/url"
	"strings"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
)

// Keep the configured transport/CA while refusing credential-bearing redirects.
func (c *Client) publicationClient() *http.Client {
	client := http.Client{}
	if c.httpClient != nil {
		client = *c.httpClient
	}
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return &client
}

func (c *Client) publicationURL(kind, id string) (string, error) {
	endpoint, err := url.Parse(c.config.Upstream.URL)
	if err != nil || endpoint.Path != protocol.Endpoint || endpoint.RawQuery != "" || endpoint.Fragment != "" || endpoint.User != nil || endpoint.Host == "" {
		return "", fmt.Errorf("invalid authority publication endpoint")
	}
	switch endpoint.Scheme {
	case "wss":
		endpoint.Scheme = "https"
	case "ws":
		endpoint.Scheme = "http"
	default:
		return "", fmt.Errorf("unsupported authority publication scheme")
	}
	if strings.ContainsAny(id, "/?#%") {
		return "", fmt.Errorf("invalid publication identity")
	}
	endpoint.Path = "/api/v1/authority/" + kind + "/" + id
	return endpoint.String(), nil
}

func permanentArtworkStatus(status int) bool {
	return status == http.StatusBadRequest || status == http.StatusRequestEntityTooLarge || status == http.StatusUnsupportedMediaType || status == http.StatusUnprocessableEntity
}
