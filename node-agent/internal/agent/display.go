package agent

import "fmt"

type DisplaySettings struct {
	Width  int `json:"width"`
	Height int `json:"height"`
	FPS    int `json:"fps"`
}

// Pointers distinguish an omitted setting from an explicitly invalid zero.
type DisplayOverrides struct {
	Width  *int `json:"width,omitempty"`
	Height *int `json:"height,omitempty"`
	FPS    *int `json:"fps,omitempty"`
}

func (d *DisplayOverrides) Validate() error {
	if d == nil {
		return nil
	}
	for _, field := range []struct {
		name             string
		value            *int
		minimum, maximum int
	}{{"width", d.Width, 320, 16384}, {"height", d.Height, 240, 16384}, {"fps", d.FPS, 1, 240}} {
		if field.value != nil && (*field.value < field.minimum || *field.value > field.maximum) {
			return fmt.Errorf("display %s must be between %d and %d", field.name, field.minimum, field.maximum)
		}
	}
	return nil
}
func (d DisplaySettings) Validate() error {
	return (&DisplayOverrides{Width: &d.Width, Height: &d.Height, FPS: &d.FPS}).Validate()
}
func ResolveDisplay(defaults LaunchProfile, overrides *DisplayOverrides) (DisplaySettings, error) {
	display := DisplaySettings{Width: defaults.Width, Height: defaults.Height, FPS: defaults.FPS}
	if overrides != nil {
		if overrides.Width != nil {
			display.Width = *overrides.Width
		}
		if overrides.Height != nil {
			display.Height = *overrides.Height
		}
		if overrides.FPS != nil {
			display.FPS = *overrides.FPS
		}
	}
	if err := display.Validate(); err != nil {
		return DisplaySettings{}, err
	}
	return display, nil
}
func (w Workload) EffectiveDisplay() DisplaySettings {
	if w.Display != nil {
		return *w.Display
	}
	// Existing state files predate per-launch overrides and retain their catalog profile.
	profile := w.Entry.Definition.Launch
	return DisplaySettings{Width: profile.Width, Height: profile.Height, FPS: profile.FPS}
}
