package operator

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
)

type Client struct{ http *http.Client }

func NewClient(socket string) *Client {
	return &Client{http: &http.Client{Timeout: 20 * time.Second, Transport: &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "unix", socket)
	}}}}
}
func (c *Client) request(ctx context.Context, method, path string, body, result any) error {
	var payload []byte
	var err error
	if body != nil {
		payload, err = json.Marshal(body)
		if err != nil {
			return err
		}
	}
	req, err := http.NewRequestWithContext(ctx, method, "http://node-agent"+path, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	response, err := c.http.Do(req)
	if err != nil {
		return fmt.Errorf("cannot reach node-agent; start 'serve' with the same configuration: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK && response.StatusCode != http.StatusAccepted {
		var problem struct {
			Error string `json:"error"`
		}
		if err := json.NewDecoder(io.LimitReader(response.Body, 1<<20)).Decode(&problem); err != nil {
			return fmt.Errorf("daemon returned HTTP %d", response.StatusCode)
		}
		return fmt.Errorf("%s", problem.Error)
	}
	return json.NewDecoder(io.LimitReader(response.Body, 16<<20)).Decode(result)
}
func (c *Client) Snapshot(ctx context.Context) (agent.Snapshot, error) {
	var s agent.Snapshot
	err := c.request(ctx, "GET", "/v1/status", nil, &s)
	return s, err
}
func (c *Client) Catalog(ctx context.Context) ([]agent.Entry, error) {
	var entries []agent.Entry
	err := c.request(ctx, "GET", "/v1/catalog", nil, &entries)
	return entries, err
}
func (c *Client) Play(ctx context.Context, command agent.Command) (agent.Result, error) {
	var r agent.Result
	err := c.request(ctx, "POST", "/v1/play", command, &r)
	return r, err
}
func (c *Client) Stop(ctx context.Context, command agent.Command) (agent.Result, error) {
	var r agent.Result
	err := c.request(ctx, "POST", "/v1/stop", command, &r)
	return r, err
}
func NewID() string {
	var data [16]byte
	if _, err := rand.Read(data[:]); err != nil {
		panic(err)
	}
	return hex.EncodeToString(data[:])
}
func NewCommand(workload string) agent.Command {
	return agent.Command{ID: NewID(), WorkloadID: workload, Expires: time.Now().UTC().Add(5 * time.Minute)}
}
func Clean(s string) string {
	return strings.Map(func(r rune) rune {
		if r < 32 || r == 127 || r >= 0x80 && r <= 0x9f {
			return -1
		}
		return r
	}, s)
}

func (c *Client) Users(ctx context.Context) ([]agent.User, error) {
	var users []agent.User
	err := c.request(ctx, "GET", "/v1/users", nil, &users)
	return users, err
}
func (c *Client) CreateUser(ctx context.Context, id, name string) (agent.User, error) {
	var user agent.User
	err := c.request(ctx, "POST", "/v1/users", map[string]string{"userId": id, "displayName": name}, &user)
	return user, err
}
func (c *Client) UpdateUser(ctx context.Context, id string, update agent.UserUpdate) (agent.User, error) {
	if !agent.ValidID(id) {
		return agent.User{}, fmt.Errorf("invalid user ID")
	}
	var user agent.User
	err := c.request(ctx, "PATCH", "/v1/users/"+id, update, &user)
	return user, err
}
