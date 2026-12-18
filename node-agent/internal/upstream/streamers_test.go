package upstream

import (
	"encoding/json"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
)

func TestStreamerPublicationRetriesWithoutBlockingCommands(t *testing.T) {
	r := &runtimeStub{containers: map[string]agent.Container{}}
	d := newDesk(t)
	m, config := newManager(t, r, &catalogStub{entry: entry()}, &agent.UpstreamConfig{URL: "ws" + strings.TrimPrefix(d.server.URL, "http") + protocol.Endpoint})
	handler := d.server.Config.Handler
	publications := make(chan string, 10)
	var attempts atomic.Int32
	d.server.Config.Handler = http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		if request.Method != "PUT" || !strings.HasPrefix(request.URL.Path, "/api/v1/authority/streamers/") {
			handler.ServeHTTP(w, request)
			return
		}
		if request.Header.Get("Authorization") != "Bearer "+testToken || request.Header.Get("X-Kumori-Connection-Id") == "" {
			t.Error("publication missing authority fence")
		}
		var body map[string]string
		if json.NewDecoder(request.Body).Decode(&body) != nil || len(body) != 1 || len(body["tokenHash"]) != 64 {
			t.Error("invalid digest-only publication")
		}
		publications <- body["tokenHash"]
		if attempts.Add(1) == 1 {
			w.WriteHeader(409)
			return
		}
		// A slow publication must not occupy the management result writer.
		<-request.Context().Done()
	})
	runClient(t, m, config, d)
	f := d.fresh(t)
	command := play("streamer", f.id)
	send(t, f, &command)
	if result(t, d, "streamer").Outcome != protocol.Accepted {
		t.Fatal("launch rejected")
	}
	for i := 0; i < 2; i++ {
		select {
		case digest := <-publications:
			if digest != m.StreamerHashes()[command.Command.WorkloadID] {
				t.Fatal("wrong digest")
			}
		case <-time.After(5 * time.Second):
			t.Fatal("publication did not retry")
		}
	}
	lookup := protocol.Lookup{RequestID: "lookup-streamer", Header: protocol.Header{Type: "lookup", ConnectionID: f.id}, CommandIDs: []string{"streamer"}}
	send(t, f, &lookup)
	d.await(t, func(v any) bool { _, ok := v.(*protocol.LookupResult); return ok })
}
