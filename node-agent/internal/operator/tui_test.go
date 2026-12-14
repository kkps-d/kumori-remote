package operator

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"
	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
)

type fakeClient struct {
	snapshot     agent.Snapshot
	entries      []agent.Entry
	err          error
	plays, stops int
	last         agent.Command
}

func (c *fakeClient) CreateUser(_ context.Context, id, name string) (agent.User, error) {
	return agent.User{ID: id, DisplayName: name}, c.err
}
func (c *fakeClient) UpdateUser(_ context.Context, id string, update agent.UserUpdate) (agent.User, error) {
	u := agent.User{ID: id, DisplayName: id}
	if update.DisplayName != nil {
		u.DisplayName = *update.DisplayName
	}
	if update.Archived != nil {
		u.Archived = *update.Archived
	}
	return u, c.err
}
func (c *fakeClient) Snapshot(context.Context) (agent.Snapshot, error) { return c.snapshot, c.err }
func (c *fakeClient) Catalog(context.Context) ([]agent.Entry, error)   { return c.entries, c.err }
func (c *fakeClient) Play(_ context.Context, command agent.Command) (agent.Result, error) {
	c.plays++
	c.last = command
	return agent.Result{WorkloadID: command.WorkloadID}, c.err
}
func (c *fakeClient) Stop(_ context.Context, command agent.Command) (agent.Result, error) {
	c.stops++
	c.last = command
	return agent.Result{WorkloadID: command.WorkloadID}, c.err
}
func tuiEntry(id string) agent.Entry {
	return agent.Entry{Definition: agent.Definition{ID: id, Name: "OpenArena " + id, Version: "0.8.8", Launch: agent.LaunchProfile{Width: 1280, Height: 720, FPS: 60}}}
}
func tuiKey(s string) tea.KeyPressMsg {
	switch s {
	case "enter":
		return tea.KeyPressMsg{Code: tea.KeyEnter}
	case "esc":
		return tea.KeyPressMsg{Code: tea.KeyEscape}
	case "tab":
		return tea.KeyPressMsg{Code: tea.KeyTab}
	case "down":
		return tea.KeyPressMsg{Code: tea.KeyDown}
	default:
		return tea.KeyPressMsg{Code: rune(s[0]), Text: s}
	}
}
func send(m tuiModel, msg tea.Msg) (tuiModel, tea.Cmd) {
	next, cmd := m.Update(msg)
	return next.(tuiModel), cmd
}
func connectedTUI() (tuiModel, *fakeClient) {
	c := &fakeClient{}
	m := newTUI(context.Background(), c)
	m, _ = send(m, refreshMsg{snapshot: agent.Snapshot{NodeID: "test", Users: []agent.User{{ID: "alice", DisplayName: "Alice"}}, Inventory: agent.Check{Ready: true}}, entries: []agent.Entry{tuiEntry("first"), tuiEntry("second")}, catalogFetched: true})
	return m, c
}
func TestTUILaunchAndStopAreExplicit(t *testing.T) {
	m, c := connectedTUI()
	m, _ = send(m, tuiKey("3"))
	m, _ = send(m, tuiKey("enter"))
	if m.mode != "pick-user" || c.plays != 0 {
		t.Fatal("launch missing user picker")
	}
	m, _ = send(m, tuiKey("enter"))
	if m.mode != "launch" {
		t.Fatal("selection skipped launch confirmation")
	}
	m, cmd := send(m, tuiKey("enter"))
	if !m.pending || cmd == nil {
		t.Fatal("launch not submitted")
	}
	m, _ = send(m, cmd())
	if c.plays != 1 || c.last.UserID != "alice" || c.last.SoftwareVersion != "0.8.8" {
		t.Fatalf("wrong launch: %+v", c.last)
	}
	launched := c.last.WorkloadID
	m.snapshot.Workloads = []agent.Workload{{ID: launched, UserID: "alice", Entry: tuiEntry("first"), State: "running"}}
	m, _ = send(m, refreshMsg{snapshot: m.snapshot})
	m, _ = send(m, tuiKey("2"))
	m, _ = send(m, tuiKey("s"))
	if m.mode != "stop" || c.stops != 0 || !strings.Contains(m.View().Content, "Save inside the game") {
		t.Fatal("stop lacks confirmation")
	}
	m, _ = send(m, tuiKey("esc"))
	if c.stops != 0 {
		t.Fatal("cancelled stop submitted")
	}
	m, _ = send(m, tuiKey("s"))
	m, cmd = send(m, tuiKey("enter"))
	m, _ = send(m, cmd())
	if c.stops != 1 || c.last.WorkloadID != launched {
		t.Fatal("wrong stop target")
	}
	m, cmd = send(m, tuiKey("q"))
	_ = m
	if cmd == nil || c.stops != 1 {
		t.Fatal("quit changed workload")
	}
}

func TestAcceptedLaunchSelectsReturnedWorkloadAfterSnapshotArrives(t *testing.T) {
	m, c := launchForm(t)
	m, cmd := send(m, tuiKey("enter"))
	result := cmd().(actionMsg)
	// The daemon can return an existing workload instead of the requested ID.
	result.result.WorkloadID = "accepted-workload"
	m, _ = send(m, result)
	if m.tab != 1 || m.mode != "" || m.selected[1] != "accepted-workload" {
		t.Fatal("accepted launch did not select the returned workload in Workloads")
	}
	if !strings.Contains(m.viewport.View(), "Waiting for workload accepted-workload") {
		t.Fatal("missing snapshot must show an explicit waiting state")
	}
	for i := range 40 {
		m.snapshot.Workloads = append(m.snapshot.Workloads, agent.Workload{ID: fmt.Sprintf("older-%02d", i), UserID: "bob", Entry: tuiEntry("older"), State: "stopped"})
	}
	m, _ = send(m, refreshMsg{snapshot: m.snapshot})
	if m.selected[1] != "accepted-workload" || m.awaitingWorkloadID != "accepted-workload" {
		t.Fatal("an earlier snapshot replaced the launch selection")
	}
	m.snapshot.Workloads = append(m.snapshot.Workloads, agent.Workload{ID: "accepted-workload", UserID: "alice", Entry: tuiEntry("launched"), State: "starting"})
	m, _ = send(m, refreshMsg{snapshot: m.snapshot})
	if m.selected[1] != "accepted-workload" || m.awaitingWorkloadID != "" || !strings.Contains(ansi.Strip(m.viewport.View()), "> alice / OpenArena launched") {
		t.Fatal("observed launch must be selected and scrolled into view")
	}
	if c.plays != 1 {
		t.Fatal("observing the workload resubmitted the launch")
	}
}

func TestLaunchFailureKeepsFormAndManualSelectionOverridesWaiting(t *testing.T) {
	m, c := launchForm(t)
	c.err = errors.New("daemon unavailable")
	m, cmd := send(m, tuiKey("enter"))
	m, _ = send(m, cmd())
	if m.tab != 2 || m.mode != "launch" || m.awaitingWorkloadID != "" {
		t.Fatal("failed launch must keep its form without redirecting")
	}
	c.err = nil
	m, cmd = send(m, tuiKey("enter"))
	m, _ = send(m, cmd())
	launched := m.selected[1]
	m.snapshot.Workloads = []agent.Workload{{ID: "other", UserID: "bob", Entry: tuiEntry("other"), State: "running"}}
	m, _ = send(m, refreshMsg{snapshot: m.snapshot})
	m, _ = send(m, tuiKey("down"))
	m.snapshot.Workloads = append(m.snapshot.Workloads, agent.Workload{ID: launched, State: "starting"})
	m, _ = send(m, refreshMsg{snapshot: m.snapshot})
	if m.selected[1] != "other" || m.awaitingWorkloadID != "" {
		t.Fatal("a later snapshot stole the operator's selection")
	}
}
func TestTUISearchSelectionResizeAndDisconnect(t *testing.T) {
	m, c := connectedTUI()
	m, _ = send(m, tuiKey("3"))
	m, _ = send(m, tuiKey("down"))
	selected := m.selected[2]
	m, _ = send(m, refreshMsg{snapshot: m.snapshot, entries: []agent.Entry{tuiEntry("second"), tuiEntry("first")}, catalogFetched: true})
	if m.selected[2] != selected {
		t.Fatal("refresh lost selection")
	}
	m, _ = send(m, tuiKey("/"))
	m.input.SetValue("first")
	m.query = "first"
	m, _ = send(m, tuiKey("enter"))
	m.ensureSelection()
	if len(m.filtered()) != 1 || m.selected[2] != "first" {
		t.Fatal("search did not filter")
	}
	for _, size := range []tea.WindowSizeMsg{{Width: 80, Height: 24}, {Width: 120, Height: 40}, {Width: 40, Height: 12}} {
		m, _ = send(m, size)
		view := m.View()
		if !view.AltScreen || strings.Count(view.Content, "\n") >= size.Height {
			t.Fatalf("view overflow at %+v", size)
		}
	}
	m, _ = send(m, refreshMsg{err: errors.New("offline")})
	m, _ = send(m, tuiKey("enter"))
	if m.mode == "launch" || c.plays != 0 {
		t.Fatal("disconnected UI allowed launch")
	}
	m, _ = send(m, refreshMsg{snapshot: m.snapshot})
	if !m.connected {
		t.Fatal("did not reconnect")
	}
}
func TestUnavailableAndStaleMonitoringLabels(t *testing.T) {
	text := SnapshotText(agent.Snapshot{Report: agent.Report{Observed: time.Now().Add(-time.Minute)}})
	if !strings.Contains(text, "unavailable") || !strings.Contains(text, "stale") {
		t.Fatal("missing unavailable/stale labels")
	}
	if Clean("evil\x1b[31m\r\n") != "evil[31m" {
		t.Fatal("terminal escape injection")
	}
}

func TestSearchInputVisibleAfterScrollingLongCatalog(t *testing.T) {
	m, _ := connectedTUI()
	m.entries = nil
	for i := 0; i < 40; i++ {
		m.entries = append(m.entries, tuiEntry(fmt.Sprintf("game-%02d", i)))
	}
	m, _ = send(m, tuiKey("3"))
	for range 30 {
		m, _ = send(m, tuiKey("down"))
	}
	if m.viewport.YOffset() == 0 {
		t.Fatal("catalog did not scroll")
	}
	m, _ = send(m, tuiKey("/"))
	if !strings.Contains(m.viewport.View(), "Search:") {
		t.Fatal("focused search field is offscreen")
	}
}
func TestWrappedRowsKeepSelectionVisible(t *testing.T) {
	for _, tab := range []int{1, 2} {
		t.Run(fmt.Sprint(tab), func(t *testing.T) {
			m, _ := connectedTUI()
			m.entries = nil
			m.snapshot.Workloads = nil
			for i := 0; i < 8; i++ {
				e := tuiEntry(fmt.Sprintf("game-%d", i))
				e.Definition.Name = strings.Repeat("long name ", 30)
				m.entries = append(m.entries, e)
				m.snapshot.Workloads = append(m.snapshot.Workloads, agent.Workload{ID: fmt.Sprintf("work-%d", i), UserID: strings.Repeat("u", 80), Entry: e, State: "running"})
			}
			m, _ = send(m, tea.WindowSizeMsg{Width: 80, Height: 24})
			m, _ = send(m, tuiKey(fmt.Sprint(tab+1)))
			for range 7 {
				m, _ = send(m, tuiKey("down"))
				if !strings.Contains(m.viewport.View(), "> ") {
					t.Fatalf("selected wrapped row is offscreen: tab %d offset %d row %d", tab, m.viewport.YOffset(), m.selectedRow)
				}
			}
		})
	}
}
