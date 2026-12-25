package agent

import (
	"encoding/json"
	"testing"
)

func TestGamepadConfigDefaultAndOptOut(t *testing.T) {
	for _, item := range []struct {
		data    string
		enabled bool
	}{{`{}`, true}, {`{"virtual_gamepad":true}`, true}, {`{"virtual_gamepad":false}`, false}} {
		var config Config
		if err := json.Unmarshal([]byte(item.data), &config); err != nil {
			t.Fatal(err)
		}
		if config.GamepadEnabled() != item.enabled {
			t.Fatalf("%s: incorrect default", item.data)
		}
	}
}
func TestGamepadEnvironmentReserved(t *testing.T) {
	for _, name := range []string{"KUMORI_VIRTUAL_GAMEPAD", "KUMORI_GAMEPAD_PORT", "VIRTUAL_GAMEPAD_PORT", "VIRTUAL_GAMEPAD_PROFILE", "VIRTUAL_GAMEPAD_PUBLISH_DEVICES"} {
		if !reservedEnv(name) {
			t.Fatalf("unreserved: %s", name)
		}
	}
}
