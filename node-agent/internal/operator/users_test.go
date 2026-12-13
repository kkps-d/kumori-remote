package operator

import (
	"fmt"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
)

func TestCatalogPickerAndUsersTab(t *testing.T) {
	m, c := connectedTUI()
	m.snapshot.Users = append(m.snapshot.Users, agent.User{ID: "bob", DisplayName: "Bob"}, agent.User{ID: "archived", DisplayName: "Hidden", Archived: true})
	m, _ = send(m, tuiKey("3"))
	m, _ = send(m, tuiKey("u"))
	if m.mode != "pick-user" || strings.Contains(m.viewport.View(), "Hidden") {
		t.Fatal("picker includes archived users or did not open")
	}
	m, _ = send(m, tuiKey("down"))
	m, _ = send(m, tuiKey("enter"))
	if m.lastUser != "bob" || m.mode != "" || c.plays != 0 {
		t.Fatal("choosing a user submitted a game")
	}
	if !strings.Contains(m.viewport.View(), "Bob [bob]") {
		t.Fatal("catalog does not show selected user")
	}
	m, _ = send(m, tuiKey("enter"))
	if m.mode != "launch" || !strings.Contains(m.viewport.View(), "Bob [bob]") {
		t.Fatal("launch confirmation has wrong user")
	}
	m, cmd := send(m, tuiKey("enter"))
	m, _ = send(m, cmd())
	if c.last.UserID != "bob" {
		t.Fatal("wrong owner submitted")
	}
	m, _ = send(m, tuiKey("4"))
	if m.tab != 3 {
		t.Fatal("Users tab missing")
	}
	m.selected[3] = "alice"
	m, _ = send(m, tuiKey("enter"))
	if m.tab != 2 || m.lastUser != "alice" {
		t.Fatal("Users selection not used by Catalog")
	}
}
func TestCreateEditArchiveRestoreUsersInTUI(t *testing.T) {
	m, _ := connectedTUI()
	m, _ = send(m, tuiKey("4"))
	m, _ = send(m, tuiKey("n"))
	m.input.SetValue("new-user")
	m, _ = send(m, tuiKey("enter"))
	if m.mode != "user-name" {
		t.Fatal("creation did not ask for display name")
	}
	m.input.SetValue("New User")
	m, cmd := send(m, tuiKey("enter"))
	m, _ = send(m, cmd())
	if u, ok := m.user("new-user"); !ok || u.DisplayName != "New User" {
		t.Fatal("new profile missing")
	}
	m, _ = send(m, tuiKey("e"))
	m.input.SetValue("Edited Name")
	m, cmd = send(m, tuiKey("enter"))
	m, _ = send(m, cmd())
	if u, _ := m.user("new-user"); u.DisplayName != "Edited Name" {
		t.Fatal("name update missing")
	}
	m.lastUser = "new-user"
	m, _ = send(m, tuiKey("a"))
	if m.mode != "user-archive" || !strings.Contains(m.viewport.View(), "save volumes") {
		t.Fatal("archive missing data-retention confirmation")
	}
	m, _ = send(m, tuiKey("esc"))
	if u, _ := m.user("new-user"); u.Archived {
		t.Fatal("cancel changed user")
	}
	m, _ = send(m, tuiKey("a"))
	m, cmd = send(m, tuiKey("enter"))
	m, _ = send(m, cmd())
	if u, _ := m.user("new-user"); !u.Archived || m.lastUser != "" {
		t.Fatal("archive not applied or stale user stayed selected")
	}
	m, _ = send(m, tuiKey("a"))
	m, cmd = send(m, tuiKey("enter"))
	m, _ = send(m, cmd())
	if u, _ := m.user("new-user"); u.Archived {
		t.Fatal("restore failed")
	}
}
func TestEmptyAndChangingUserPickerNeverLaunchesWrongOwner(t *testing.T) {
	m, c := connectedTUI()
	m.snapshot.Users = nil
	m, _ = send(m, tuiKey("3"))
	m, _ = send(m, tuiKey("enter"))
	if !strings.Contains(m.viewport.View(), "No active users") {
		t.Fatal("missing empty picker guidance")
	}
	m, cmd := send(m, tuiKey("enter"))
	if cmd != nil || c.plays != 0 {
		t.Fatal("empty picker launched a game")
	}
	m, _ = send(m, tuiKey("n"))
	if m.tab != 3 || m.mode != "user-id" {
		t.Fatal("empty picker cannot create first user")
	}
	m, _ = send(m, tuiKey("esc"))
	m.snapshot.Users = []agent.User{{ID: "alice", DisplayName: "Alice"}}
	m.lastUser = "alice"
	m, _ = send(m, tuiKey("3"))
	m, _ = send(m, tuiKey("enter"))
	snapshot := m.snapshot
	snapshot.Users[0].Archived = true
	m, _ = send(m, refreshMsg{snapshot: snapshot})
	m, cmd = send(m, tuiKey("enter"))
	if cmd != nil || c.plays != 0 || m.mode != "pick-user" {
		t.Fatal("archived confirmation submitted an owner")
	}
}
func TestLongUserPickerKeepsSelectionVisibleAcrossRefresh(t *testing.T) {
	m, _ := connectedTUI()
	m.snapshot.Users = nil
	for i := 0; i < 35; i++ {
		m.snapshot.Users = append(m.snapshot.Users, agent.User{ID: fmt.Sprintf("user-%02d", i), DisplayName: strings.Repeat("Long Name ", 10)})
	}
	m, _ = send(m, tea.WindowSizeMsg{Width: 80, Height: 24})
	m, _ = send(m, tuiKey("3"))
	m, _ = send(m, tuiKey("u"))
	for range 30 {
		m, _ = send(m, tuiKey("down"))
		if !strings.Contains(m.viewport.View(), "> ") {
			t.Fatal("picker selection is offscreen")
		}
	}
	chosen := m.pickerID
	m, _ = send(m, refreshMsg{snapshot: m.snapshot})
	if m.pickerID != chosen {
		t.Fatal("refresh lost picker choice")
	}
}
func TestActiveWorkloadPreventsArchiveInTUI(t *testing.T) {
	m, _ := connectedTUI()
	m.snapshot.Workloads = []agent.Workload{{ID: "work", UserID: "alice", State: "stopping"}}
	m, _ = send(m, tuiKey("4"))
	m, _ = send(m, tuiKey("a"))
	if m.mode == "user-archive" || !strings.Contains(m.message, "cleanup") {
		t.Fatal("archive ignored active cleanup")
	}
}
func TestUserChangeFailureIsVisibleAndRetainsForm(t *testing.T) {
	m, c := connectedTUI()
	m, _ = send(m, tuiKey("4"))
	m, _ = send(m, tuiKey("e"))
	c.err = fmt.Errorf("disk full")
	m.input.SetValue("Changed")
	m, cmd := send(m, tuiKey("enter"))
	m, _ = send(m, cmd())
	if m.mode != "user-edit" || m.pending || !strings.Contains(m.message, "disk full") {
		t.Fatal("failed update lost form or error")
	}
}

func TestCatalogSearchDoesNotTriggerUserShortcut(t *testing.T) {
	m, _ := connectedTUI()
	m, _ = send(m, tuiKey("3"))
	m, _ = send(m, tuiKey("/"))
	m, _ = send(m, tuiKey("u"))
	if m.mode != "search" || m.query != "u" {
		t.Fatal("typing a user shortcut interrupted search")
	}
}

func TestUserChangesKeepSelectedProfileVisible(t *testing.T) {
	m, _ := connectedTUI()
	m.snapshot.Users = nil
	for i := 0; i < 35; i++ {
		m.snapshot.Users = append(m.snapshot.Users, agent.User{ID: fmt.Sprintf("user-%02d", i), DisplayName: fmt.Sprintf("User %02d", i)})
	}
	m, _ = send(m, tuiKey("4"))
	for range 30 {
		m, _ = send(m, tuiKey("down"))
	}
	target := m.selected[3]
	m, _ = send(m, tuiKey("e"))
	m.input.SetValue("Zulu Renamed")
	m, cmd := send(m, tuiKey("enter"))
	m, _ = send(m, cmd())
	if m.selected[3] != target || !strings.Contains(m.viewport.View(), "> Zulu Renamed") {
		t.Fatal("edited user is offscreen")
	}
	m, _ = send(m, tuiKey("n"))
	m.input.SetValue("zz-new")
	m, _ = send(m, tuiKey("enter"))
	m.input.SetValue("Zzz New")
	m, cmd = send(m, tuiKey("enter"))
	m, _ = send(m, cmd())
	if !strings.Contains(m.viewport.View(), "> Zzz New") {
		t.Fatal("created user is offscreen")
	}
}
func TestPickerRefreshChoosesRemainingActiveUser(t *testing.T) {
	m, _ := connectedTUI()
	m.snapshot.Users = append(m.snapshot.Users, agent.User{ID: "bob", DisplayName: "Bob"})
	m, _ = send(m, tuiKey("3"))
	m, _ = send(m, tuiKey("u"))
	snapshot := m.snapshot
	snapshot.Users[0].Archived = true
	m, _ = send(m, refreshMsg{snapshot: snapshot})
	if m.pickerID != "bob" || !strings.Contains(m.viewport.View(), "> Bob") {
		t.Fatal("picker lost selection after archive")
	}
	m, _ = send(m, tuiKey("enter"))
	if m.lastUser != "bob" {
		t.Fatal("remaining selection cannot be chosen")
	}
}

func TestArchivedPickerFallbackIsVisibleAfterScrolling(t *testing.T) {
	m, _ := connectedTUI()
	m.snapshot.Users = nil
	for i := 0; i < 35; i++ {
		m.snapshot.Users = append(m.snapshot.Users, agent.User{ID: fmt.Sprintf("user-%02d", i), DisplayName: fmt.Sprintf("User %02d", i)})
	}
	m, _ = send(m, tuiKey("3"))
	m, _ = send(m, tuiKey("u"))
	for range 30 {
		m, _ = send(m, tuiKey("down"))
	}
	if m.viewport.YOffset() == 0 {
		t.Fatal("picker did not scroll")
	}
	snapshot := m.snapshot
	snapshot.Users[30].Archived = true
	m, _ = send(m, refreshMsg{snapshot: snapshot})
	if m.pickerID != "user-00" || !strings.Contains(m.viewport.View(), "> User 00") {
		t.Fatal("fallback user is selected offscreen")
	}
}
