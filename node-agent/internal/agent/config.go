package agent

import (
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
)

type Config struct {
	VirtualGamepad          *bool               `json:"virtual_gamepad,omitempty"`
	LobbyNetwork            *LobbyNetworkConfig `json:"lobby_network,omitempty"`
	RegistryHost            string              `json:"registry_host"`
	RegistryCredentialsFile string              `json:"registry_credentials_file"`
	PreparationSeconds      int                 `json:"preparation_timeout_seconds"`
	Upstream                *UpstreamConfig     `json:"upstream,omitempty"`
	NodeID                  string              `json:"node_id"`
	StateDir                string              `json:"state_directory"`
	RepositoryURL           string              `json:"repository_url"`
	TokenFile               string              `json:"catalog_token_file"`
	GPUPCI                  string              `json:"gpu_pci"`
	StartupSeconds          int                 `json:"startup_timeout_seconds"`
	StopSeconds             int                 `json:"stop_timeout_seconds"`
	ReconcileSeconds        int                 `json:"reconcile_interval_seconds"`
	MonitorSeconds          int                 `json:"monitor_interval_seconds"`
}

type LobbyNetworkConfig struct {
	HelperImage    string `json:"helper_image"`
	SignalingIP    string `json:"signaling_ip"`
	TURNAddress    string `json:"turn_address"`
	TURNRelayFirst uint16 `json:"turn_relay_first"`
	TURNRelayLast  uint16 `json:"turn_relay_last"`
}

type UpstreamConfig struct {
	URL            string `json:"url"`
	FrontDeskID    string `json:"front_desk_id"`
	CredentialFile string `json:"credential_file"`
	CABundleFile   string `json:"ca_bundle_file,omitempty"`
}

var pciAddress = regexp.MustCompile(`^[0-9a-f]{4}:[0-9a-f]{2}:[0-9a-f]{2}\.[0-7]$`)

func ValidID(s string) bool { return protocol.ValidID(s) }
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
	if c.RegistryHost == "" || c.RegistryCredentialsFile == "" || protocol.ValidateImage(c.RegistryHost+"/runtime@sha256:"+strings.Repeat("a", 64), c.RegistryHost) != nil {
		return c, fmt.Errorf("registry_host and registry_credentials_file are required")
	}
	base, err := filepath.Abs(filepath.Dir(path))
	if err != nil {
		return c, err
	}
	for _, p := range []*string{&c.StateDir, &c.TokenFile, &c.RegistryCredentialsFile} {
		if !filepath.IsAbs(*p) {
			*p = filepath.Join(base, *p)
		}
	}
	if c.Upstream != nil {
		u, err := url.Parse(c.Upstream.URL)
		if err != nil || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || u.Path != protocol.Endpoint || u.RawPath != "" {
			return c, fmt.Errorf("upstream.url must name the execution authority endpoint without credentials or query")
		}
		ip := net.ParseIP(u.Hostname())
		if u.Scheme != "wss" && !(u.Scheme == "ws" && ip != nil && ip.IsLoopback()) {
			return c, fmt.Errorf("upstream.url requires WSS; WS is allowed only on literal loopback")
		}
		if !ValidID(c.Upstream.FrontDeskID) || c.Upstream.CredentialFile == "" {
			return c, fmt.Errorf("upstream.front_desk_id and credential_file are required")
		}
		if !filepath.IsAbs(c.Upstream.CredentialFile) {
			c.Upstream.CredentialFile = filepath.Join(base, c.Upstream.CredentialFile)
		}
		if c.Upstream.CABundleFile != "" {
			if strings.ContainsAny(c.Upstream.CABundleFile, ",\n\r") {
				return c, fmt.Errorf("upstream.ca_bundle_file must not contain commas or newlines")
			}
			if !filepath.IsAbs(c.Upstream.CABundleFile) {
				c.Upstream.CABundleFile = filepath.Join(base, c.Upstream.CABundleFile)
			}
		}
	}
	if lobby := c.LobbyNetwork; lobby != nil {
		ip, ipErr := netip.ParseAddr(lobby.SignalingIP)
		turn, turnErr := netip.ParseAddrPort(lobby.TURNAddress)
		if c.Upstream == nil || lobby.HelperImage == "" || strings.HasPrefix(lobby.HelperImage, "-") ||
			ipErr != nil || !ip.Is4() || ip.IsLoopback() || ip.IsUnspecified() || ip.IsMulticast() ||
			turnErr != nil || !turn.Addr().Is4() || turn.Addr().IsLoopback() || turn.Addr().IsUnspecified() ||
			turn.Addr().IsMulticast() || turn.Port() == 0 || lobby.TURNRelayFirst == 0 || lobby.TURNRelayFirst > lobby.TURNRelayLast {
			return c, fmt.Errorf("lobby_network requires upstream, a local helper image, IPv4 signaling and TURN endpoints, and a TURN relay port range")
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
	if c.PreparationSeconds == 0 {
		c.PreparationSeconds = 3600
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
	for _, seconds := range []int{c.PreparationSeconds, c.StartupSeconds, c.StopSeconds, c.ReconcileSeconds, c.MonitorSeconds} {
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

func (c Config) PreparationTimeout() time.Duration {
	if c.PreparationSeconds == 0 {
		return time.Hour
	}
	return time.Duration(c.PreparationSeconds) * time.Second
}

func (c Config) GamepadEnabled() bool { return c.VirtualGamepad == nil || *c.VirtualGamepad }
