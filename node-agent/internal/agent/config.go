package agent

import (
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"time"
)

type Config struct {
	NodeID           string `json:"node_id"`
	StateDir         string `json:"state_directory"`
	RepositoryURL    string `json:"repository_url"`
	TokenFile        string `json:"catalog_token_file"`
	GPUPCI           string `json:"gpu_pci"`
	StartupSeconds   int    `json:"startup_timeout_seconds"`
	StopSeconds      int    `json:"stop_timeout_seconds"`
	ReconcileSeconds int    `json:"reconcile_interval_seconds"`
	MonitorSeconds   int    `json:"monitor_interval_seconds"`
}

var identifier = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$`)
var pciAddress = regexp.MustCompile(`^[0-9a-f]{4}:[0-9a-f]{2}:[0-9a-f]{2}\.[0-7]$`)

func ValidID(s string) bool { return identifier.MatchString(s) }
func LoadConfig(path string) (Config, error) {
	var c Config
	f, err := os.Open(path)
	if err != nil {
		return c, err
	}
	defer f.Close()
	dec := json.NewDecoder(f)
	dec.DisallowUnknownFields()
	if err := dec.Decode(&c); err != nil {
		return c, err
	}
	var trailing any
	if err := dec.Decode(&trailing); err != io.EOF {
		return c, fmt.Errorf("configuration must contain exactly one JSON object")
	}
	if !ValidID(c.NodeID) || !pciAddress.MatchString(c.GPUPCI) {
		return c, fmt.Errorf("node_id must be a stable identifier and gpu_pci a lowercase PCI address")
	}
	if c.StateDir == "" || c.TokenFile == "" {
		return c, fmt.Errorf("state_directory and catalog_token_file are required")
	}
	base, err := filepath.Abs(filepath.Dir(path))
	if err != nil {
		return c, err
	}
	for _, p := range []*string{&c.StateDir, &c.TokenFile} {
		if !filepath.IsAbs(*p) {
			*p = filepath.Join(base, *p)
		}
	}
	if len(c.Socket()) > 100 {
		return c, fmt.Errorf("state_directory is too long for a Unix socket")
	}
	u, err := url.Parse(c.RepositoryURL)
	if err != nil || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.Path != "" && u.Path != "/" {
		return c, fmt.Errorf("repository_url must be a repository origin without credentials or query")
	}
	if u.Scheme != "https" && (u.Scheme != "http" || !privateHost(u.Hostname())) {
		return c, fmt.Errorf("repository_url requires HTTPS or a private/loopback HTTP address")
	}
	if c.StartupSeconds == 0 {
		c.StartupSeconds = 180
	}
	if c.StopSeconds == 0 {
		c.StopSeconds = 15
	}
	if c.ReconcileSeconds == 0 {
		c.ReconcileSeconds = 2
	}
	if c.MonitorSeconds == 0 {
		c.MonitorSeconds = 5
	}
	for _, seconds := range []int{c.StartupSeconds, c.StopSeconds, c.ReconcileSeconds, c.MonitorSeconds} {
		if seconds < 1 || seconds > 86400 {
			return c, fmt.Errorf("timeouts and intervals must be between 1 and 86400 seconds")
		}
	}
	return c, nil
}
func privateHost(host string) bool {
	ip := net.ParseIP(host)
	return host == "localhost" || ip != nil && (ip.IsLoopback() || ip.IsPrivate())
}
func (c Config) Socket() string                { return filepath.Join(c.StateDir, "agent.sock") }
func (c Config) StartupTimeout() time.Duration { return time.Duration(c.StartupSeconds) * time.Second }
