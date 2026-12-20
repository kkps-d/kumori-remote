package linuxhost

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
)

func (d *Docker) CheckImage(ctx context.Context, e agent.Entry) error {
	if err := d.Config.CheckRegistry(ctx, e.Definition.Image); err != nil {
		return err
	}
	if _, _, err := d.gpu(ctx); err != nil {
		return &agent.CommandError{Code: protocol.NodeUnavailable, Message: err.Error()}
	}
	return nil
}
func (d *Docker) PullImage(ctx context.Context, e agent.Entry) error {
	if err := protocol.ValidateImage(e.Definition.Image, d.Config.RegistryHost); err != nil || d.Config.RegistryHost == "" {
		return fmt.Errorf("untrusted runtime registry")
	}
	credentials, err := d.Config.RegistryCredentials()
	if err != nil {
		return err
	}
	directory, err := os.MkdirTemp("", "kumori-registry-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(directory)
	config := map[string]any{"auths": map[string]any{d.Config.RegistryHost: map[string]string{"auth": base64.StdEncoding.EncodeToString([]byte(credentials.Username + ":" + credentials.Password))}}}
	data, err := json.Marshal(config)
	if err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(directory, "config.json"), data, 0600); err != nil {
		return err
	}
	// Isolate Docker from operator credentials and helpers. Secrets never enter argv.
	_, err = d.run(ctx, d.Config.PreparationTimeout(), "--config", directory, "pull", "--platform", "linux/amd64", e.Definition.Image)
	return err
}
