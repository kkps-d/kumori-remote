package server

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
)

// Isolated HTTP/auth/storage and WSS receiver, with deterministic streamer replies.
// WebRTC media is simulated in the browser; this does not exercise public TURN.
func TestBrowserStreamFixtureServer(t *testing.T) {
	if os.Getenv("KUMORI_STREAM_FIXTURE") != "1" {
		t.Skip("opt-in browser fixture")
	}
	ui, err := filepath.Abs("../../ui/dist")
	if err != nil {
		t.Fatal(err)
	}
	f := streamSetup(t, func(config *Config) { config.UIDirectory = ui })
	ctx, cancel := context.WithCancel(context.Background())
	refreshed := make(chan struct{})
	go func() {
		defer close(refreshed)
		ticker := time.NewTicker(time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case now := <-ticker.C:
				_ = f.store.Transact(ctx, func(s *domain.State) error {
					s.Observation.InventoryReceived = now
					s.Observation.CatalogStatus.ObservedAt = &now
					return nil
				})
			}
		}
	}()
	t.Cleanup(func() { cancel(); <-refreshed })

	go func() {
		sequence := 0
		settings := map[string]any{"width": 1280, "height": 720, "framerate": 30, "bitrateKbps": 8000, "encoder": "x264"}
		for {
			_, data, err := f.conn.Read(context.Background())
			if err != nil {
				return
			}
			var request map[string]any
			if json.Unmarshal(data, &request) != nil {
				return
			}
			status := 200
			body := "{}"
			id, _ := request["sessionId"].(string)
			switch request["operation"] {
			case "offer":
				sequence++
				id = fmt.Sprintf("browser-viewer-%d", sequence)
				status = 201
				body = "answer-sdp"
			case "stop":
				status = 204
			case "update", "info":
				if update, ok := request["settings"].(map[string]any); ok {
					for k, v := range update {
						settings[k] = v
					}
				}
				value := map[string]any{"state": "active", "source": map[string]int{"width": 1920, "height": 1080}, "settings": settings, "limits": map[string]any{"resolution": map[string]int{"width": 1920, "height": 1080}, "framerate": 120, "bitrateKbps": 25000}, "encoders": []any{map[string]any{"id": "x264", "label": "x264", "available": true}}, "inputAvailable": true, "audioAvailable": true, "touchSupported": false, "gamepadSupported": true}
				encoded, _ := json.Marshal(value)
				body = string(encoded)
			case "stats":
				body = `{"framesEncoded":10,"totalEncodeTimeMs":5}`
			}
			encoded, _ := json.Marshal(map[string]any{"requestId": request["requestId"], "status": status, "body": body, "sessionId": id})
			if f.conn.Write(context.Background(), 1, encoded) != nil {
				return
			}
		}
	}()
	fmt.Println("KUMORI_UI_URL=" + f.http.URL)
	waitForBrowserStop()
}
