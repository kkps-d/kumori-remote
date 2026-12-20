package agent

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
)

func TestRegistryAuthenticationTrustAndFailures(t *testing.T) {
	status := 200
	requests := 0
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests++
		for _, mediaType := range []string{"application/vnd.oci.image.index.v1+json", "application/vnd.docker.distribution.manifest.list.v2+json"} {
			if !strings.Contains(r.Header.Get("Accept"), mediaType) {
				t.Errorf("missing manifest type %s", mediaType)
			}
		}
		username, password, ok := r.BasicAuth()
		if !ok || username != "node" || password != "private" || r.Method != "HEAD" {
			t.Error("missing scoped authentication")
		}
		w.Header().Set("Docker-Content-Digest", "sha256:"+strings.Repeat("a", 64))
		if status == 302 {
			w.Header().Set("Location", "https://evil.example/v2/")
		}
		w.WriteHeader(status)
	}))
	defer server.Close()
	original := http.DefaultTransport
	transport := original.(*http.Transport).Clone()
	roots := x509.NewCertPool()
	roots.AddCert(server.Certificate())
	transport.TLSClientConfig = &tls.Config{RootCAs: roots, MinVersion: tls.VersionTLS12}
	http.DefaultTransport = transport
	defer func() { http.DefaultTransport = original; transport.CloseIdleConnections() }()
	file := filepath.Join(t.TempDir(), "credentials.json")
	data, _ := json.Marshal(RegistryCredentials{Username: "node", Password: "private"})
	if err := os.WriteFile(file, data, 0600); err != nil {
		t.Fatal(err)
	}
	host := strings.TrimPrefix(server.URL, "https://")
	config := Config{RegistryHost: host, RegistryCredentialsFile: file}
	image := host + "/kumori/game@sha256:" + strings.Repeat("a", 64)
	if err := config.CheckRegistry(context.Background(), image); err != nil {
		t.Fatal(err)
	}
	for code, want := range map[int]protocol.Code{401: protocol.RegistryDenied, 403: protocol.RegistryDenied, 404: protocol.ImageUnavailable, 503: protocol.RegistryUnavailable, 302: protocol.RegistryUnavailable} {
		status = code
		err := config.CheckRegistry(context.Background(), image)
		failure, ok := err.(*CommandError)
		if !ok || failure.Code != want {
			t.Fatalf("%d: %v", code, err)
		}
	}
	before := requests
	if config.CheckRegistry(context.Background(), strings.Replace(image, host, "evil.example", 1)) == nil || requests != before {
		t.Fatal("untrusted host reached transport")
	}
	server.Close()
	if err := config.CheckRegistry(context.Background(), image); err == nil {
		t.Fatal("offline registry accepted")
	}

}
