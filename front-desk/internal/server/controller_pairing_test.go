package server

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"
)

func controllerPhoneRequest(t *testing.T, base, token, action string) *http.Response {
	t.Helper()
	body := ""
	if action == "offer" {
		body = "v=0\r\n"
	}
	request, err := http.NewRequest("POST", base+"/"+action, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Authorization", "Bearer "+token)
	if action == "offer" {
		request.Header.Set("Content-Type", "application/sdp")
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	return response
}

func TestPhonePairingScopesRelayAndRevocation(t *testing.T) {
	f := streamSetup(t)
	sessionID := "0123456789abcdef0123456789abcdef"
	owner := offerStream(t, f, sessionID, false) + "/controller"
	phone := f.http.URL + "/api/v1/controllers/" + sessionID
	checkStatus(t, rawStream(t, f.bob, "POST", owner, "", ""), 404)
	otherLogin := newBrowser(t, f.http.URL, "alice")
	checkStatus(t, rawStream(t, otherLogin, "POST", owner, "", ""), 404)
	create := func() string {
		body := checkStatus(t, rawStream(t, f.alice, "POST", owner, "", ""), 201)
		var invite struct{ Token string }
		if err := json.Unmarshal([]byte(body), &invite); err != nil || !validControllerToken(invite.Token) {
			t.Fatalf("invalid invite response: %v", err)
		}
		return invite.Token
	}
	expired := create()
	f.app.mu.Lock()
	f.app.viewers[sessionID].controller.expires = time.Now().Add(-time.Minute)
	f.app.mu.Unlock()
	checkStatus(t, controllerPhoneRequest(t, phone, expired, "redeem"), 404)

	token := create()
	checkStatus(t, controllerPhoneRequest(t, phone, token, "offer"), 404)
	data := checkStatus(t, controllerPhoneRequest(t, phone, token, "redeem"), 200)
	if !strings.Contains(data, `"iceTransportPolicy":"relay"`) || strings.Contains(data, f.app.turn.secret) {
		t.Fatal("expected phone-only relay credentials")
	}
	checkStatus(t, controllerPhoneRequest(t, phone, token, "redeem"), 404)
	done := make(chan *http.Response, 1)
	go func() { done <- controllerPhoneRequest(t, phone, token, "offer") }()
	signaling := readStream(t, f.conn)
	if signaling["operation"] != "controllerOffer" || signaling["sessionId"] != sessionID ||
		!strings.HasPrefix(signaling["turnUrl"].(string), "turn://") {
		t.Fatal("wrong controller signaling operation")
	}
	writeStream(t, f.conn, map[string]any{"requestId": signaling["requestId"], "status": 201, "body": "phone answer"})
	if answer := checkStatus(t, <-done, 201); answer != "phone answer" {
		t.Fatal("missing data-channel answer")
	}
	checkStatus(t, controllerPhoneRequest(t, phone, token, "offer"), 404)
	go func() { done <- rawStream(t, f.alice, "DELETE", owner, "", "") }()
	revoke := readStream(t, f.conn)
	if revoke["operation"] != "controllerStop" || revoke["controllerId"] != signaling["controllerId"] {
		t.Fatal("revoke must target just the paired controller")
	}
	writeStream(t, f.conn, map[string]any{"requestId": revoke["requestId"], "status": 204, "body": ""})
	checkStatus(t, <-done, 204)
	f.app.mu.Lock()
	defer f.app.mu.Unlock()
	if f.app.viewers[sessionID].reason != "" || f.app.viewers[sessionID].controller != nil {
		t.Fatal("revocation must preserve the viewer and remove its controller")
	}
}
