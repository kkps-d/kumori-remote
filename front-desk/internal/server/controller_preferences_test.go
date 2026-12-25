package server

import (
	"encoding/json"
	"testing"
)

func testControllerLayout() map[string]any {
	controls := map[string]any{}
	for _, id := range controllerControls {
		controls[id] = map[string]any{"anchor": "left", "x": .2, "y": .3, "size": 64, "offsetX": 0, "offsetY": 0, "hidden": false}
	}
	return map[string]any{"version": 1, "opacity": .75, "portrait": controls, "landscape": controls}
}
func TestControllerPreferencesAreValidatedPersistedAndAccountScoped(t *testing.T) {
	f := setup(t)
	f.account(t, "alice", "alice-player")
	f.account(t, "bob", "bob-player")
	alice := newBrowser(t, f.http.URL, "alice")
	bob := newBrowser(t, f.http.URL, "bob")
	const path = "/api/v1/preferences/controller"
	bob.expect(t, "GET", path, "", nil, 200)
	layout := testControllerLayout()
	alice.expect(t, "PUT", path, "", map[string]any{"layout": layout}, 204)
	var saved struct {
		Layout json.RawMessage `json:"layout"`
	}
	if err := json.Unmarshal(alice.expect(t, "GET", path, "", nil, 200), &saved); err != nil || !validControllerLayout(saved.Layout) {
		t.Fatal("layout did not round trip", err)
	}
	var other struct {
		Layout any `json:"layout"`
	}
	if err := json.Unmarshal(bob.expect(t, "GET", path, "", nil, 200), &other); err != nil || other.Layout != nil {
		t.Fatal("another account received the layout", err)
	}
	// A new login reads the persisted account record rather than browser-local state.
	newBrowser(t, f.http.URL, "alice").expect(t, "GET", path, "", nil, 200)
	badCSRF := *alice
	badCSRF.csrf = "wrong"
	badCSRF.expect(t, "PUT", path, "", map[string]any{"layout": layout}, 403)
	for _, invalid := range []any{nil, map[string]any{"version": 2}, map[string]any{"version": 1, "portrait": map[string]any{}}} {
		alice.expect(t, "PUT", path, "", map[string]any{"layout": invalid}, 400)
	}
	layout["portrait"].(map[string]any)["south"].(map[string]any)["size"] = 10000
	alice.expect(t, "PUT", path, "", map[string]any{"layout": layout}, 400)
	alice.expect(t, "GET", path, "", nil, 200)
}

func TestControllerPreferencesVersionTwo(t *testing.T) {
	f := setup(t)
	f.account(t, "alice", "alice-player")
	alice := newBrowser(t, f.http.URL, "alice")
	const path = "/api/v1/preferences/controller"
	layout := testControllerLayout()
	layout["version"] = 2
	layout["grid"] = map[string]any{"enabled": true, "size": 20}
	layout["triggerTravelPx"] = 80
	for _, orientation := range []string{"portrait", "landscape"} {
		controls := layout[orientation].(map[string]any)
		for _, id := range []string{"dpad_group", "face_group"} {
			controls[id] = map[string]any{"anchor": "right", "x": .2, "y": .3, "size": 140, "offsetX": 0, "offsetY": 0, "hidden": false}
		}
	}
	alice.expect(t, "PUT", path, "", map[string]any{"layout": layout}, 204)
	var saved struct {
		Layout map[string]any `json:"layout"`
	}
	if err := json.Unmarshal(newBrowser(t, f.http.URL, "alice").expect(t, "GET", path, "", nil, 200), &saved); err != nil || saved.Layout["triggerTravelPx"] != float64(80) {
		t.Fatal("version two settings did not persist", err)
	}
	for _, invalid := range []any{0, 401, nil} {
		layout["triggerTravelPx"] = invalid
		alice.expect(t, "PUT", path, "", map[string]any{"layout": layout}, 400)
	}
	layout["triggerTravelPx"] = 80
	layout["grid"].(map[string]any)["size"] = 0
	alice.expect(t, "PUT", path, "", map[string]any{"layout": layout}, 400)
	layout["grid"].(map[string]any)["size"] = 20
	layout["landscape"].(map[string]any)["face_group"].(map[string]any)["size"] = 44
	alice.expect(t, "PUT", path, "", map[string]any{"layout": layout}, 400)
	layout["landscape"].(map[string]any)["face_group"].(map[string]any)["size"] = 140
	layout["triggerMode"] = "digital"
	alice.expect(t, "PUT", path, "", map[string]any{"layout": layout}, 204)
	layout["triggerMode"] = "hair"
	alice.expect(t, "PUT", path, "", map[string]any{"layout": layout}, 400)
}
