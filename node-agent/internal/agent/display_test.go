package agent

import (
	"context"
	"reflect"
	"testing"
)

func integer(value int) *int { return &value }
func TestDisplayDefaultsAndPartialOverrides(t *testing.T) {
	defaults := testEntry().Definition.Launch
	for _, test := range []struct {
		name      string
		overrides *DisplayOverrides
		want      DisplaySettings
	}{{"omitted", nil, DisplaySettings{1280, 720, 60}}, {"empty", &DisplayOverrides{}, DisplaySettings{1280, 720, 60}}, {"fps only", &DisplayOverrides{FPS: integer(120)}, DisplaySettings{1280, 720, 120}}, {"width only", &DisplayOverrides{Width: integer(1920)}, DisplaySettings{1920, 720, 60}}, {"height only", &DisplayOverrides{Height: integer(1080)}, DisplaySettings{1280, 1080, 60}}, {"all", &DisplayOverrides{Width: integer(1920), Height: integer(1080), FPS: integer(120)}, DisplaySettings{1920, 1080, 120}}} {
		t.Run(test.name, func(t *testing.T) {
			got, err := ResolveDisplay(defaults, test.overrides)
			if err != nil || got != test.want {
				t.Fatalf("got %+v, %v", got, err)
			}
		})
	}
}
func TestInvalidDisplayOverridesDoNotCreateUsersOrWorkloads(t *testing.T) {
	for _, overrides := range []*DisplayOverrides{{Width: integer(0)}, {Width: integer(-1)}, {Width: integer(16385)}, {Height: integer(239)}, {Height: integer(16385)}, {FPS: integer(0)}, {FPS: integer(241)}} {
		m, r, store := testManager(t)
		request := command("bad-display", "invalid")
		request.Display = overrides
		if _, err := m.Play(context.Background(), request); err == nil {
			t.Fatalf("invalid overrides accepted: %+v", overrides)
		}
		if r.creates != 0 || len(store.state.Workloads) != 0 || len(store.state.Users) != 0 || len(store.state.Commands) != 1 {
			t.Fatal("invalid display changed launch state or was not durably rejected")
		}
	}
}
func TestAcceptedDisplayPersistsWithoutChangingCatalog(t *testing.T) {
	m, r, store := testManager(t)
	defaults := clone(testEntry())
	request := command("override", "work")
	request.Display = &DisplayOverrides{Width: integer(1920), FPS: integer(120)}
	if _, err := m.Play(context.Background(), request); err != nil {
		t.Fatal(err)
	}
	workload := m.current("work")
	if workload.EffectiveDisplay() != (DisplaySettings{1920, 720, 120}) {
		t.Fatal("partial override not resolved")
	}
	if !reflect.DeepEqual(workload.Entry, defaults) {
		t.Fatal("catalog snapshot modified by override")
	}
	recovered, err := NewManager(m.config, r, m.catalog, nil, store)
	if err != nil || recovered.current("work").EffectiveDisplay() != workload.EffectiveDisplay() {
		t.Fatal("restart lost effective display")
	}
	if got := m.catalog.(fakeCatalog).entries[0]; !reflect.DeepEqual(clone(got), defaults) {
		t.Fatal("shared catalog mutated")
	}
	request.Display.FPS = integer(60)
	if _, err := m.Play(context.Background(), request); err == nil {
		t.Fatal("changed display accepted as same command")
	}
	duplicate := command("duplicate", "another")
	duplicate.Display = &DisplayOverrides{Height: integer(1080)}
	result, err := m.Play(context.Background(), duplicate)
	if err != nil || result.WorkloadID != "work" || m.current("work").EffectiveDisplay() != workload.EffectiveDisplay() {
		t.Fatal("duplicate Play changed existing workload display")
	}
}
func TestLegacyWorkloadUsesStoredCatalogDisplay(t *testing.T) {
	m, r, store := testManager(t)
	launchRunning(t, m, "legacy")
	w := store.state.Workloads["legacy"]
	w.Display = nil
	store.state.Workloads[w.ID] = w
	restored, err := NewManager(m.config, r, m.catalog, nil, store)
	if err != nil {
		t.Fatal(err)
	}
	if got := restored.current(w.ID).EffectiveDisplay(); got != (DisplaySettings{1280, 720, 60}) {
		t.Fatalf("legacy defaults changed: %+v", got)
	}
}

func TestStopDoesNotAcceptDisplayOverrides(t *testing.T) {
	m, _, _ := testManager(t)
	launchRunning(t, m, "work")
	request := command("stop", "work")
	request.Display = &DisplayOverrides{FPS: integer(30)}
	if _, err := m.Stop(context.Background(), request); err == nil {
		t.Fatal("stop silently ignored display overrides")
	}
	if m.current("work").State != "running" {
		t.Fatal("invalid stop changed workload")
	}
}

func TestDisplayCommandResultDoesNotExposePersistedPointers(t *testing.T) {
	m, _, _ := testManager(t)
	request := command("immutable", "work")
	request.Display = &DisplayOverrides{FPS: integer(120)}
	result, err := m.Play(context.Background(), request)
	if err != nil {
		t.Fatal(err)
	}
	*result.Command.Display.FPS = 30
	retry, err := m.Play(context.Background(), request)
	if err != nil || *retry.Command.Display.FPS != 120 {
		t.Fatal("returned result mutated command history")
	}
	*retry.Command.Display.FPS = 60
	if _, err := m.Play(context.Background(), request); err != nil {
		t.Fatal("retry result exposed persisted command pointers")
	}
}
