package server

import (
	"crypto/hmac"
	"crypto/sha1"
	"encoding/base64"
	"fmt"
	"net"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
)

type turnConfig struct{ address, secret string }
type iceServer struct {
	URLs       string `json:"urls"`
	Username   string `json:"username"`
	Credential string `json:"credential"`
}

func loadTURN(c Config) (*turnConfig, error) {
	if c.TURNAddress == "" && c.TURNSecretFile == "" {
		return nil, nil
	}
	host, port, err := net.SplitHostPort(c.TURNAddress)
	number, portErr := strconv.Atoi(port)
	ip := net.ParseIP(host)
	if err != nil || portErr != nil || number < 1 || number > 65535 || ip == nil || ip.To4() == nil || strings.Contains(host, ":") || c.TURNSecretFile == "" {
		return nil, fmt.Errorf("set turn_address to IPv4:port and turn_secret_file to a private coturn secret file")
	}
	info, err := os.Stat(c.TURNSecretFile)
	if err != nil || !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 {
		return nil, fmt.Errorf("turn_secret_file must be a readable private regular file (mode 0600)")
	}
	secret, err := os.ReadFile(c.TURNSecretFile)
	if err != nil || !validStreamerSecret(strings.TrimSpace(string(secret))) {
		return nil, fmt.Errorf("turn_secret_file must contain coturn's 64 lowercase hexadecimal shared secret")
	}
	return &turnConfig{c.TURNAddress, strings.TrimSpace(string(secret))}, nil
}
func (t *turnConfig) credentials() (iceServer, error) {
	id, err := protocol.NewID()
	if err != nil {
		return iceServer{}, err
	}
	username := strconv.FormatInt(time.Now().Unix()+600, 10) + ":" + id
	mac := hmac.New(sha1.New, []byte(t.secret))
	mac.Write([]byte(username))
	return iceServer{"turn:" + t.address + "?transport=udp", username, base64.StdEncoding.EncodeToString(mac.Sum(nil))}, nil
}
func (t *turnConfig) agentURL() (string, error) {
	credentials, err := t.credentials()
	if err != nil {
		return "", err
	}
	return "turn://" + url.UserPassword(credentials.Username, credentials.Credential).String() + "@" + t.address, nil
}
