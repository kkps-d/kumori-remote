// Package upstream adapts the durable lifecycle manager to the authority protocol.
package upstream

import (
	"context"
	"encoding/hex"
	"errors"
	"io"
	"math/rand/v2"
	"net/http"
	"os"
	"runtime/debug"
	"strings"
	"time"

	"github.com/coder/websocket"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
)

type failure struct {
	reason string
	pause  bool
	code   websocket.StatusCode
}

func (e *failure) Error() string { return e.reason }
func invalid(reason string) error {
	return &failure{reason: reason, pause: true, code: websocket.StatusPolicyViolation}
}
func oversized(reason string) error {
	return &failure{reason: reason, pause: true, code: websocket.StatusMessageTooBig}
}
func transient(reason string) error {
	return &failure{reason: reason, code: websocket.StatusInternalError}
}

// ReadCredential deliberately returns no path, token or underlying OS error.
func ReadCredential(path string) (string, error) {
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 || info.Size() > 4096 {
		return "", invalid("upstream credential must be a private regular file of at most 4096 bytes")
	}
	file, err := os.Open(path)
	if err != nil {
		return "", invalid("cannot open upstream credential file; correct it and restart")
	}
	defer file.Close()
	info, err = file.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 || info.Size() > 4096 {
		return "", invalid("upstream credential must be a private regular file of at most 4096 bytes")
	}
	data, err := io.ReadAll(io.LimitReader(file, 4097))
	if err != nil || len(data) > 4096 {
		return "", invalid("cannot read upstream credential file")
	}
	token := strings.TrimSpace(string(data))
	decoded, err := hex.DecodeString(token)
	if err != nil || len(decoded) != 32 || len(token) != 64 {
		return "", invalid("upstream credential must contain one 256-bit hexadecimal token")
	}
	return token, nil
}

type Client struct {
	httpClient      *http.Client
	config          agent.Config
	manager         *agent.Manager
	bootID          string
	version         string
	retryUnit       time.Duration
	pingInterval    time.Duration
	pongTimeout     time.Duration
	ackTimeout      time.Duration
	snapshotTimeout time.Duration
	publishInterval time.Duration
	writeTimeout    time.Duration
}

func New(config agent.Config, manager *agent.Manager) (*Client, error) {
	boot, err := protocol.NewID()
	if err != nil {
		return nil, err
	}
	version := "0.1.0-dev"
	if info, ok := debug.ReadBuildInfo(); ok && info.Main.Version != "" && info.Main.Version != "(devel)" {
		version = info.Main.Version
	}
	return &Client{config: config, manager: manager, bootID: boot, version: version, retryUnit: time.Second, pingInterval: protocol.PingInterval, pongTimeout: protocol.PongTimeout, ackTimeout: protocol.SnapshotAckTimeout, snapshotTimeout: protocol.SnapshotTimeout, publishInterval: protocol.PublishInterval, writeTimeout: protocol.WriteTimeout}, nil
}
func (c *Client) status(state, reason string, retry *time.Time) {
	c.manager.SetUpstream(agent.UpstreamStatus{State: state, Reason: reason, RetryAt: retry})
}
func (c *Client) Run(ctx context.Context) {
	if c.config.Upstream == nil {
		return
	}
	token, err := ReadCredential(c.config.Upstream.CredentialFile)
	if err != nil {
		c.status("paused", err.Error(), nil)
		return
	}
	ready := make(chan struct{})
	refreshDone := make(chan struct{})
	refreshCtx, stopRefresh := context.WithCancel(ctx)
	defer func() { stopRefresh(); <-refreshDone }()
	go func() {
		defer close(refreshDone)
		_, _ = c.manager.ListCatalog(refreshCtx)
		close(ready)
		ticker := time.NewTicker(protocol.CatalogRefreshInterval)
		defer ticker.Stop()
		for {
			select {
			case <-refreshCtx.Done():
				return
			case <-ticker.C:
				_, _ = c.manager.ListCatalog(refreshCtx)
			}
		}
	}()
	attempt := 0
	for ctx.Err() == nil {
		c.status("connecting", "", nil)
		synced, err := c.connect(ctx, token, ready)
		if ctx.Err() != nil {
			c.status("disconnected", "daemon is shutting down", nil)
			return
		}
		reason := "connection lost; retrying"
		var f *failure
		if errors.As(err, &f) {
			reason = f.reason
			if f.pause {
				c.status("paused", reason+"; correct configuration or enrollment and restart", nil)
				return
			}
		}
		switch websocket.CloseStatus(err) {
		case websocket.StatusProtocolError, websocket.StatusPolicyViolation, websocket.StatusMessageTooBig, websocket.StatusCode(protocol.CloseRevoked), websocket.StatusCode(protocol.CloseSuperseded):
			c.status("paused", "front desk rejected or superseded the connection; check enrollment and restart", nil)
			return
		}
		if synced {
			attempt = 0
		}
		delay := backoff(attempt, c.retryUnit)
		if attempt < 5 {
			attempt++
		}
		retry := time.Now().UTC().Add(delay)
		c.status("retrying", reason, &retry)
		timer := time.NewTimer(delay)
		select {
		case <-ctx.Done():
			timer.Stop()
		case <-timer.C:
		}
	}
}
func backoff(attempt int, unit time.Duration) time.Duration {
	base := min(time.Duration(1<<min(attempt, 5))*unit, 30*unit)
	return min(base+time.Duration(rand.Float64()*0.2*float64(base)), 30*unit)
}
func (c *Client) connect(ctx context.Context, token string, ready <-chan struct{}) (bool, error) {
	dialCtx, cancel := context.WithTimeout(ctx, protocol.HelloTimeout)
	defer cancel()
	httpClient := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	if c.httpClient != nil {
		copy := *c.httpClient
		copy.CheckRedirect = httpClient.CheckRedirect
		httpClient = &copy
	}
	conn, response, err := websocket.Dial(dialCtx, c.config.Upstream.URL, &websocket.DialOptions{HTTPClient: httpClient, Subprotocols: []string{protocol.Subprotocol}, HTTPHeader: http.Header{"Authorization": []string{"Bearer " + token}}, CompressionMode: websocket.CompressionDisabled})
	if err != nil {
		if response != nil {
			if response.Body != nil {
				_ = response.Body.Close()
			}
			if response.StatusCode == 401 || response.StatusCode == 403 || response.StatusCode == 426 || response.StatusCode >= 300 && response.StatusCode < 400 {
				return false, invalid("front desk rejected authentication or protocol negotiation")
			}
		}
		return false, transient("cannot establish upstream connection")
	}
	defer conn.CloseNow()
	if conn.Subprotocol() != protocol.Subprotocol {
		return false, invalid("front desk selected an unsupported subprotocol")
	}
	// Read one extra byte ourselves to classify overflow consistently. The
	// library's own size-limit error does not expose a typed local close status.
	conn.SetReadLimit(protocol.MaxMessageBytes + 1)
	hello := protocol.Hello{Type: "hello", AuthorityID: c.config.NodeID, StateID: c.manager.StateID(), BootID: c.bootID, AgentVersion: c.version, Kind: "standalone"}
	if err := writeMessage(ctx, conn, &hello); err != nil {
		return false, err
	}
	welcomeCtx, stopWelcome := context.WithTimeout(ctx, protocol.HelloTimeout)
	kind, data, err := readMessage(welcomeCtx, conn)
	stopWelcome()
	if err != nil {
		return false, err
	}
	decoded, err := protocol.Decode(data)
	welcome, ok := decoded.(*protocol.Welcome)
	if err != nil || kind != websocket.MessageText || !ok || welcome.FrontDeskID != c.config.Upstream.FrontDeskID {
		return false, invalid("front desk welcome or service identity rejected")
	}
	admission, err := c.manager.ActivateConnection(welcome.ConnectionID)
	if err != nil {
		return false, invalid("cannot activate management connection")
	}
	defer admission.Close()
	c.status("synchronizing", "", nil)
	synchronized, err := c.session(ctx, conn, welcome.ConnectionID, admission, ready)
	return synchronized, err
}
func readMessage(ctx context.Context, conn *websocket.Conn) (websocket.MessageType, []byte, error) {
	kind, reader, err := conn.Reader(ctx)
	if err != nil {
		return kind, nil, err
	}
	data, err := io.ReadAll(io.LimitReader(reader, protocol.MaxMessageBytes+1))
	if len(data) > protocol.MaxMessageBytes {
		return kind, nil, oversized("management frame exceeds protocol limits")
	}
	return kind, data, err
}
func writeMessage(ctx context.Context, conn *websocket.Conn, message any) error {
	data, err := encode(message)
	if err != nil {
		return invalid("local management message failed validation")
	}
	writeCtx, cancel := context.WithTimeout(ctx, protocol.WriteTimeout)
	defer cancel()
	return conn.Write(writeCtx, websocket.MessageText, data)
}
