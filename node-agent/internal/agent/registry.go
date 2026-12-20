package agent

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
)

type RegistryCredentials struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

func (c Config) RegistryCredentials() (RegistryCredentials, error) {
	var credentials RegistryCredentials
	data, err := ReadPrivateFile(c.RegistryCredentialsFile, 4096)
	if err != nil {
		return credentials, fmt.Errorf("read registry credentials: %w", err)
	}
	if err := json.Unmarshal(data, &credentials); err != nil || credentials.Username == "" || credentials.Password == "" {
		return credentials, fmt.Errorf("registry credentials require username and password")
	}
	return credentials, nil
}

// CheckRegistry never follows redirects or sends credentials to a catalog-selected host.
func (c Config) CheckRegistry(ctx context.Context, image string) error {
	if err := protocol.ValidateImage(image, c.RegistryHost); err != nil || c.RegistryHost == "" {
		return &CommandError{Code: protocol.ImageUnavailable, Message: "runtime image registry is not trusted"}
	}
	credentials, err := c.RegistryCredentials()
	if err != nil {
		return &CommandError{Code: protocol.RegistryDenied, Message: "registry credentials unavailable"}
	}
	reference := strings.SplitN(strings.TrimPrefix(image, c.RegistryHost+"/"), "@", 2)
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	request, err := http.NewRequestWithContext(ctx, http.MethodHead, "https://"+c.RegistryHost+"/v2/"+reference[0]+"/manifests/"+reference[1], nil)
	if err != nil {
		return err
	}
	request.SetBasicAuth(credentials.Username, credentials.Password)
	request.Header.Set("Accept", "application/vnd.oci.image.manifest.v1+json, application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.v2+json, application/vnd.docker.distribution.manifest.list.v2+json")
	client := &http.Client{Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	response, err := client.Do(request)
	if err != nil {
		return &CommandError{Code: protocol.RegistryUnavailable, Message: "Registry unavailable"}
	}
	defer response.Body.Close()
	switch response.StatusCode {
	case 200:
		if response.Header.Get("Docker-Content-Digest") != reference[1] {
			return &CommandError{Code: protocol.ImageUnavailable, Message: "registry returned an unexpected manifest digest"}
		}
		return nil
	case 401, 403:
		return &CommandError{Code: protocol.RegistryDenied, Message: "Registry access denied"}
	case 404:
		return &CommandError{Code: protocol.ImageUnavailable, Message: "Runtime image unavailable"}
	default:
		return &CommandError{Code: protocol.RegistryUnavailable, Message: "Registry unavailable"}
	}
}

// ImageSource owns authenticated manifest access and cancellable image transport.
type ImageSource interface {
	CheckImage(context.Context, Entry) error
	PullImage(context.Context, Entry) error
}
