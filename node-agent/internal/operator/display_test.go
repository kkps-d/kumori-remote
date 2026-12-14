package operator

import (
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
)

func launchForm(t *testing.T) (tuiModel, *fakeClient) {
	t.Helper()
	m, c := connectedTUI()
	m.lastUser = "alice"
	m, _ = send(m, tuiKey("3"))
	m, _ = send(m, tuiKey("enter"))
	if m.mode != "launch" {
		t.Fatal("launch form missing")
	}
	return m, c
}
func TestLaunchDisplayFieldsDefaultAndPartialOverride(t *testing.T) {
	m, c := launchForm(t)
	if !strings.Contains(m.viewport.View(), "1280x720 @ 60 FPS") {
		t.Fatal("defaults not previewed")
	}
	m, cmd := send(m, tuiKey("enter"))
	m, _ = send(m, cmd())
	if c.last.Display != nil {
		t.Fatal("blank form sent overrides")
	}
	m, _ = send(m, tuiKey("3"))
	m, _ = send(m, tuiKey("enter"))
	m, _ = send(m, tuiKey("tab"))
	if m.displayFocus != 0 {
		t.Fatal("Tab did not focus width")
	}
	m.displayInputs[0].SetValue("1920")
	m, _ = send(m, tuiKey("tab"))
	m, _ = send(m, tuiKey("tab"))
	m.displayInputs[2].SetValue("120")
	m, _ = send(m, tuiKey("enter"))
	if m.displayFocus != 3 {
		t.Fatal("Enter did not move to Launch")
	}
	m, cmd = send(m, tuiKey("enter"))
	m, _ = send(m, cmd())
	if c.last.Display == nil || *c.last.Display.Width != 1920 || c.last.Display.Height != nil || *c.last.Display.FPS != 120 {
		t.Fatalf("partial settings lost: %+v", c.last.Display)
	}
}
func TestInvalidDisplayBlocksLaunchAndResetUsesDefaults(t *testing.T) {
	for _, value := range []string{"zero", "0", "16385"} {
		m, c := launchForm(t)
		m.displayInputs[0].SetValue(value)
		m, cmd := send(m, tuiKey("enter"))
		if cmd != nil || c.plays != 0 || m.pending || !strings.Contains(m.message, "display width") {
			t.Fatalf("invalid width submitted: %q", value)
		}
		m, _ = send(m, tuiKey("r"))
		if m.displayInputs[0].Value() != "" || !strings.Contains(m.viewport.View(), "1280x720 @ 60 FPS") {
			t.Fatal("reset did not restore catalog preview")
		}
	}
}
func TestDisplayDraftSurvivesUserPickerAndRefresh(t *testing.T) {
	m, c := launchForm(t)
	m.snapshot.Users = append(m.snapshot.Users, agent.User{ID: "bob", DisplayName: "Bob"})
	m.displayInputs[1].SetValue("1080")
	m, _ = send(m, tuiKey("u"))
	m, _ = send(m, tuiKey("down"))
	m, _ = send(m, tuiKey("enter"))
	m, _ = send(m, refreshMsg{snapshot: m.snapshot})
	if m.displayInputs[1].Value() != "1080" || m.lastUser != "bob" {
		t.Fatal("user change or refresh reset display draft")
	}
	m, cmd := send(m, tuiKey("enter"))
	m, _ = send(m, cmd())
	if c.last.UserID != "bob" || c.last.Display.Height == nil || *c.last.Display.Height != 1080 {
		t.Fatal("wrong owner/display submitted")
	}
	m, _ = send(m, tuiKey("3"))
	m, _ = send(m, tuiKey("enter"))
	if m.displayInputs[1].Value() != "" {
		t.Fatal("next launch reused prior overrides")
	}
}
func TestDisplayFieldsRemainVisibleAtSupportedSizes(t *testing.T) {
	for _, size := range []tea.WindowSizeMsg{{Width: 80, Height: 24}, {Width: 120, Height: 40}} {
		m, _ := launchForm(t)
		m, _ = send(m, size)
		for range 4 {
			m, _ = send(m, tuiKey("tab"))
			if !strings.Contains(m.viewport.View(), "> ") {
				t.Fatalf("focused control hidden at %+v", size)
			}
		}
	}
}
func TestWorkloadDetailsShowEffectiveAndLegacyDisplay(t *testing.T) {
	w := agent.Workload{Entry: tuiEntry("game"), Display: &agent.DisplaySettings{Width: 1920, Height: 1080, FPS: 120}}
	if !strings.Contains(WorkloadText(w), "1920x1080 @ 120 FPS") {
		t.Fatal("effective display missing")
	}
	w.Display = nil
	if !strings.Contains(WorkloadText(w), "1280x720 @ 60 FPS") {
		t.Fatal("legacy profile missing")
	}
}

func TestLaunchActionVisibleWithLongLabels(t *testing.T) {
	for _, hasUser := range []bool{false, true} {
		m, _ := connectedTUI()
		m.entries[0].Definition.Name = strings.Repeat("Long Game Name ", 14)
		m.entries[0].Definition.Version = strings.Repeat("v", 80)
		m.snapshot.Users[0].ID = strings.Repeat("u", 80)
		m.snapshot.Users[0].DisplayName = strings.Repeat("Long User ", 10)
		if hasUser {
			m.lastUser = m.snapshot.Users[0].ID
		}
		m, _ = send(m, tea.WindowSizeMsg{Width: 80, Height: 24})
		m, _ = send(m, tuiKey("3"))
		m, _ = send(m, tuiKey("enter"))
		if !hasUser {
			m, _ = send(m, tuiKey("enter"))
		}
		if m.mode != "launch" || !strings.Contains(m.viewport.View(), "> Launch") {
			t.Fatalf("focused action is offscreen; existing user=%t", hasUser)
		}
	}
}
func TestDisplayUserPickerOpensOnVisibleSelection(t *testing.T) {
	m, _ := launchForm(t)
	for i := 0; i < 35; i++ {
		id := strings.Repeat("x", i+1)
		m.snapshot.Users = append(m.snapshot.Users, agent.User{ID: id, DisplayName: id})
		m.lastUser = id
	}
	m, _ = send(m, tuiKey("u"))
	if !strings.Contains(m.viewport.View(), "> ") {
		t.Fatal("current user is offscreen when picker opens")
	}
}
