package upstream

import (
	"context"
	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPublicationUsesConfiguredTLSAndRefusesRedirects(t *testing.T) {
	target := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { t.Error("redirect followed") }))
	defer target.Close()
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, target.URL, http.StatusFound) }))
	defer server.Close()
	c := &Client{config: agent.Config{Upstream: &agent.UpstreamConfig{URL: strings.Replace(server.URL, "https:", "wss:", 1) + "/api/v1/authority/connect"}}, httpClient: server.Client()}
	endpoint, err := c.publicationURL("artwork", strings.Repeat("a", 64))
	if err != nil {
		t.Fatal(err)
	}
	request, _ := http.NewRequestWithContext(context.Background(), "PUT", endpoint, nil)
	response, err := c.publicationClient().Do(request)
	if err != nil {
		t.Fatal("configured private CA was ignored", err)
	}
	defer response.Body.Close()
	if response.StatusCode != 302 {
		t.Fatal(response.StatusCode)
	}
	if _, err := c.publicationURL("artwork", "../other"); err == nil {
		t.Fatal("invalid identity accepted")
	}
}
