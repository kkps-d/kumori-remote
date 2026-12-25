package server

import (
	"bytes"
	"encoding/json"
	"math"
	"net/http"

	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
)

// Wire schema: web-stream-client/headless/docs/controller.md. Keep unknown versions intact on GET.
type controllerPlacement struct {
	Anchor  string   `json:"anchor"`
	X       *float64 `json:"x"`
	Y       *float64 `json:"y"`
	Size    *float64 `json:"size"`
	OffsetX *float64 `json:"offsetX"`
	OffsetY *float64 `json:"offsetY"`
	Hidden  *bool    `json:"hidden"`
}
type controllerGrid struct {
	Enabled *bool    `json:"enabled"`
	Size    *float64 `json:"size"`
}
type controllerLayout struct {
	Grid            *controllerGrid                `json:"grid,omitempty"`
	TriggerMode     *string                        `json:"triggerMode,omitempty"`
	TriggerTravelPx *float64                       `json:"triggerTravelPx,omitempty"`
	Version         int                            `json:"version"`
	Opacity         float64                        `json:"opacity"`
	Portrait        map[string]controllerPlacement `json:"portrait"`
	Landscape       map[string]controllerPlacement `json:"landscape"`
}

var controllerControls = []string{"south", "east", "west", "north", "dpad_up", "dpad_down", "dpad_left", "dpad_right", "left_bumper", "right_bumper", "left_stick", "right_stick", "back", "start", "guide", "left_axis", "right_axis", "left_trigger", "right_trigger"}

func validControllerLayout(raw json.RawMessage) bool {
	if len(raw) > 16384 {
		return false
	}
	var layout controllerLayout
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&layout) != nil || (layout.Version != 1 && layout.Version != 2) || layout.Opacity < .25 || layout.Opacity > 1 {
		return false
	}
	inRange := func(value *float64, min, max float64) bool {
		return value != nil && !math.IsNaN(*value) && !math.IsInf(*value, 0) && *value >= min && *value <= max
	}
	var fields map[string]json.RawMessage
	if json.Unmarshal(raw, &fields) != nil {
		return false
	}
	ids := controllerControls
	if layout.Version == 1 {
		if len(fields) != 4 || layout.Grid != nil || layout.TriggerMode != nil || layout.TriggerTravelPx != nil {
			return false
		}
	} else {
		_, hasTriggerMode := fields["triggerMode"]
		expectedFields := 6
		if hasTriggerMode {
			expectedFields = 7
			if layout.TriggerMode == nil || (*layout.TriggerMode != "analog" && *layout.TriggerMode != "digital") {
				return false
			}
		}
		if len(fields) != expectedFields || layout.Grid == nil || layout.Grid.Enabled == nil || !inRange(layout.Grid.Size, 8, 64) || !inRange(layout.TriggerTravelPx, 24, 400) {
			return false
		}
		ids = append(append([]string{}, controllerControls...), "dpad_group", "face_group")
	}
	for _, controls := range []map[string]controllerPlacement{layout.Portrait, layout.Landscape} {
		if len(controls) != len(ids) {
			return false
		}
		for _, id := range ids {
			minSize, maxSize := 44.0, 140.0
			if id == "dpad_group" || id == "face_group" {
				minSize, maxSize = 140, 240
			}
			p, exists := controls[id]
			if !exists || (p.Anchor != "left" && p.Anchor != "right") || !inRange(p.X, 0, 1) || !inRange(p.Y, 0, 1) || !inRange(p.OffsetX, -200, 200) || !inRange(p.OffsetY, -200, 200) || !inRange(p.Size, minSize, maxSize) || p.Hidden == nil {
				return false
			}
		}
	}
	return true
}
func (a *App) controllerPreferences(w http.ResponseWriter, r *http.Request) {
	if r.Method == "GET" {
		state, err := a.repo.Read(r.Context())
		if err != nil {
			failure(w, err)
			return
		}
		respond(w, 200, map[string]any{"layout": state.Accounts[actor(r).Account.ID].ControllerLayout})
		return
	}
	var body struct {
		Layout json.RawMessage `json:"layout"`
	}
	if err := decode(w, r, &body); err != nil {
		failure(w, err)
		return
	}
	if !validControllerLayout(body.Layout) {
		failure(w, fail(400, "invalid controller layout"))
		return
	}
	if err := a.mutate(r, false, func(state *domain.State) error {
		account := state.Accounts[actor(r).Account.ID]
		account.ControllerLayout = append(json.RawMessage(nil), body.Layout...)
		state.Accounts[account.ID] = account
		return nil
	}); err != nil {
		failure(w, err)
		return
	}
	respond(w, 204, nil)
}
