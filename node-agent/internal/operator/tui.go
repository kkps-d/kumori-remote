package operator

import (
	"context"
	"fmt"
	"os"
	"sort"
	"strings"
	"time"

	"charm.land/bubbles/v2/textinput"
	"charm.land/bubbles/v2/viewport"
	tea "charm.land/bubbletea/v2"
	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/colorprofile"
	"github.com/charmbracelet/x/term"
	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
)

type operatorClient interface {
	Snapshot(context.Context) (agent.Snapshot, error)
	Catalog(context.Context) ([]agent.Entry, error)
	Play(context.Context, agent.Command) (agent.Result, error)
	Stop(context.Context, agent.Command) (agent.Result, error)
	CreateUser(context.Context, string, string) (agent.User, error)
	UpdateUser(context.Context, string, agent.UserUpdate) (agent.User, error)
}
type refreshMsg struct {
	snapshot       agent.Snapshot
	entries        []agent.Entry
	err            error
	catalogErr     error
	catalogFetched bool
}
type actionMsg struct {
	result agent.Result
	err    error
}
type tickMsg time.Time
type tuiModel struct {
	ctx           context.Context
	client        operatorClient
	snapshot      agent.Snapshot
	entries       []agent.Entry
	tab           int
	selectedRow   int
	selected      [4]string
	mode          string
	query         string
	input         textinput.Model
	viewport      viewport.Model
	width, height int
	loaded        bool
	connected     bool
	pending       bool
	message       string
	catalogError  string
	lastCatalog   time.Time
	launchEntry   agent.Entry
	stopWorkload  agent.Workload
	lastUser      string
	pickerID      string
	pickerLaunch  bool
	newUserID     string
	managedUser   agent.User
	displayInputs [3]textinput.Model
	displayFocus  int
}

func newTUI(ctx context.Context, c operatorClient) tuiModel {
	input := textinput.New()
	input.CharLimit = 80
	input.Placeholder = "stable-user-id"
	return tuiModel{ctx: ctx, client: c, input: input, viewport: viewport.New(viewport.WithWidth(80), viewport.WithHeight(15)), width: 80, height: 24}
}
func RunTUI(ctx context.Context, client *Client) error {
	if !term.IsTerminal(os.Stdin.Fd()) || !term.IsTerminal(os.Stdout.Fd()) {
		return fmt.Errorf("tui requires an interactive terminal; use catalog, play, stop, status or monitor --json instead")
	}
	options := []tea.ProgramOption{tea.WithContext(ctx)}
	if _, disabled := os.LookupEnv("NO_COLOR"); disabled {
		options = append(options, tea.WithColorProfile(colorprofile.Ascii))
	}
	_, err := tea.NewProgram(newTUI(ctx, client), options...).Run()
	if ctx.Err() != nil {
		return nil
	}
	return err
}
func (m tuiModel) fetch(catalog bool) tea.Cmd {
	return func() tea.Msg {
		s, err := m.client.Snapshot(m.ctx)
		msg := refreshMsg{snapshot: s, err: err, catalogFetched: catalog}
		if catalog && err == nil {
			msg.entries, msg.catalogErr = m.client.Catalog(m.ctx)
		}
		return msg
	}
}
func tick() tea.Cmd              { return tea.Tick(2*time.Second, func(t time.Time) tea.Msg { return tickMsg(t) }) }
func (m tuiModel) Init() tea.Cmd { return m.fetch(true) }
func (m tuiModel) Update(msg tea.Msg) (tea.Model, tea.Cmd) {
	switch msg := msg.(type) {
	case tea.WindowSizeMsg:
		m.width, m.height = msg.Width, msg.Height
		m.viewport.SetWidth(max(10, msg.Width-2))
		m.viewport.SetHeight(max(1, msg.Height-9))
		m.input.SetWidth(max(5, min(50, msg.Width-8)))
		m.renderContent()
		if m.mode == "launch" {
			m.scrollSelection()
		}
		return m, nil
	case refreshMsg:
		previousPickerID := m.pickerID
		m.loaded = true
		m.connected = msg.err == nil
		if msg.err != nil {
			m.message = "Disconnected: " + Clean(msg.err.Error())
		} else {
			m.snapshot = msg.snapshot
			if strings.HasPrefix(m.message, "Disconnected:") {
				m.message = "Reconnected; current daemon state loaded."
			}
		}
		if msg.catalogFetched && msg.err == nil {
			m.lastCatalog = time.Now()
			if msg.catalogErr != nil {
				m.catalogError = Clean(msg.catalogErr.Error())
			} else {
				m.entries = msg.entries
				m.catalogError = ""
			}
		}
		m.ensureCatalogUser()
		if m.mode == "pick-user" {
			m.ensurePickerSelection()
		}
		m.ensureSelection()
		m.renderContent()
		if m.mode == "pick-user" && m.pickerID != previousPickerID {
			m.scrollSelection()
		}
		return m, tick()
	case tickMsg:
		return m, m.fetch(m.tab == 2 && time.Since(m.lastCatalog) > 30*time.Second || m.lastCatalog.IsZero())
	case userActionMsg:
		m.pending = false
		if msg.err != nil {
			m.message = "User change not confirmed: " + Clean(msg.err.Error())
		} else {
			m.applyUser(msg.user)
			m.selected[3] = msg.user.ID
			m.ensureCatalogUser()
			m.message = msg.message
			m.mode = ""
			m.input.Blur()
		}
		m.renderContent()
		if msg.err == nil {
			m.scrollSelection()
		}
		return m, nil
	case actionMsg:
		m.pending = false
		if msg.err != nil {
			m.message = "Action not confirmed: " + Clean(msg.err.Error()) + ". Inspect workload status before retrying."
		} else {
			m.message = "Accepted for workload " + msg.result.WorkloadID + "; waiting for observed state."
			m.mode = ""
			m.input.Blur()
		}
		m.renderContent()
		return m, nil
	case tea.KeyPressMsg:
		key := msg.String()
		if key == "ctrl+c" {
			return m, tea.Quit
		}
		if next, cmd, handled := m.userKeys(msg); handled {
			return next, cmd
		}
		if m.mode == "search" {
			if key == "esc" || key == "enter" {
				m.mode = ""
				m.input.Blur()
				m.renderContent()
				return m, nil
			}
			var cmd tea.Cmd
			m.input, cmd = m.input.Update(msg)
			m.query = m.input.Value()
			m.ensureSelection()
			m.renderContent()
			return m, cmd
		}
		if m.mode == "stop" {
			switch key {
			case "esc", "n":
				if !m.pending {
					m.mode = ""
					m.renderContent()
				}
				return m, nil
			case "enter", "y":
				if m.pending || !m.connected {
					return m, nil
				}
				m.pending = true
				request := NewCommand(m.stopWorkload.ID)
				m.message = "Submitting stop..."
				return m, func() tea.Msg { r, err := m.client.Stop(m.ctx, request); return actionMsg{r, err} }
			}
			return m, nil
		}
		switch key {
		case "q":
			return m, tea.Quit
		case "tab", "shift+tab", "1", "2", "3", "4":
			m.mode = ""
			if key == "tab" {
				m.tab = (m.tab + 1) % 4
			} else if key == "shift+tab" {
				m.tab = (m.tab + 3) % 4
			} else {
				m.tab = int(key[0] - '1')
			}
			m.ensureSelection()
			m.viewport.GotoTop()
			m.renderContent()
			return m, nil
		case "up", "k", "down", "j":
			if m.tab != 0 {
				ids := m.visibleIDs()
				index := 0
				for i, id := range ids {
					if id == m.selected[m.tab] {
						index = i
					}
				}
				if key == "up" || key == "k" {
					index--
				} else {
					index++
				}
				if len(ids) > 0 {
					m.selected[m.tab] = ids[max(0, min(index, len(ids)-1))]
				}
				m.renderContent()
				m.scrollSelection()
				return m, nil
			}
		case "/":
			if m.tab == 2 {
				m.mode = "search"
				m.viewport.GotoTop()
				m.input.CharLimit = 100
				m.input.SetValue(m.query)
				m.input.Placeholder = "search games"
				m.renderContent()
				return m, m.input.Focus()
			}
		case "enter", "p":
			if m.tab == 1 {
				for _, w := range m.snapshot.Workloads {
					if w.ID == m.selected[1] {
						m.mode = "details"
						m.viewport.GotoTop()
						m.renderContent()
						return m, nil
					}
				}
			}
			if m.tab == 2 && m.connected && m.catalogError == "" {
				for _, e := range m.filtered() {
					if e.Definition.ID == m.selected[2] {
						m.launchEntry = e
						m.resetLaunchDisplay()
						m.message = ""
						m.viewport.GotoTop()
						m.input.Blur()
						user, exists := m.user(m.lastUser)
						if !exists || user.Archived {
							m.openUserPicker(true)
						} else {
							m.mode = "launch"
							m.renderContent()
							m.scrollSelection()
						}
						return m, nil
					}
				}
			}
		case "s":
			if m.tab == 1 && m.connected {
				for _, w := range m.snapshot.Workloads {
					if w.ID == m.selected[1] && !w.Terminal() {
						m.stopWorkload = w
						m.mode = "stop"
						m.message = ""
						m.viewport.GotoTop()
						m.renderContent()
						return m, nil
					}
				}
			}
		case "esc":
			m.mode = ""
			m.query = ""
			m.ensureSelection()
			m.renderContent()
			return m, nil
		}
	}
	var cmd tea.Cmd
	m.viewport, cmd = m.viewport.Update(msg)
	return m, cmd
}
func (m tuiModel) filtered() []agent.Entry {
	entries := []agent.Entry{}
	for _, e := range m.entries {
		if strings.Contains(strings.ToLower(e.Definition.Name+" "+e.Definition.ID), strings.ToLower(m.query)) {
			entries = append(entries, e)
		}
	}
	return entries
}
func (m tuiModel) visibleIDs() []string {
	ids := []string{}
	if m.tab == 1 {
		for _, w := range m.snapshot.Workloads {
			ids = append(ids, w.ID)
		}
	} else if m.tab == 2 {
		for _, e := range m.filtered() {
			ids = append(ids, e.Definition.ID)
		}
	}
	if m.tab == 3 {
		for _, u := range m.snapshot.Users {
			ids = append(ids, u.ID)
		}
	}
	return ids
}
func (m *tuiModel) ensureSelection() {
	ids := m.visibleIDs()
	for _, id := range ids {
		if id == m.selected[m.tab] {
			return
		}
	}
	m.selected[m.tab] = ""
	if len(ids) > 0 {
		m.selected[m.tab] = ids[0]
	}
}
func (m *tuiModel) renderContent() {
	body := ""
	switch m.mode {
	case "details":
		for _, w := range m.snapshot.Workloads {
			if w.ID == m.selected[1] {
				body = WorkloadText(w) + "\nEsc: back    s: stop"
			}
		}
	case "stop":
		body = fmt.Sprintf("Stop %s for %s?\n\nWorkload: %s\n\nSave inside the game before stopping.\nThe container will be removed; player data will be kept.\n\nEnter/y: stop    Esc/n: cancel", Clean(m.stopWorkload.Entry.Definition.Name), Clean(m.stopWorkload.UserID), m.stopWorkload.ID)
	default:
		switch m.tab {
		case 0:
			body = SnapshotText(m.snapshot)
		case 1:
			if len(m.snapshot.Workloads) == 0 {
				body = "No workloads yet. Open Catalog to launch a game."
			}
			for _, w := range m.snapshot.Workloads {
				marker := "  "
				if w.ID == m.selected[1] {
					marker = "> "
				}
				body += fmt.Sprintf("%s%s / %s (%s)  [%s]\n", marker, Clean(w.UserID), Clean(w.Entry.Definition.Name), Clean(w.Entry.Definition.Version), w.State)
			}
			for _, w := range m.snapshot.Workloads {
				if w.ID == m.selected[1] {
					body += "\n" + WorkloadText(w)
				}
			}
		case 2:
			label := "not selected (u to choose)"
			if u, ok := m.user(m.lastUser); ok && !u.Archived {
				label = userLabel(u) + " (u to change)"
			}
			body = "User: " + label + "\n\n"
			if m.mode == "search" {
				body += "Search: " + m.input.View() + "\n\n"
			} else {
				body += "Filter: " + Clean(m.query) + "  (/ to search, Esc to clear)\n\n"
			}
			if m.catalogError != "" {
				body += "Catalog unavailable: " + m.catalogError + "\nCached entries cannot be launched until refreshed.\n\n"
			}
			entries := m.filtered()
			if len(entries) == 0 {
				body += "No matching catalog entries. Publish/activate software in the repository."
			}
			for _, e := range entries {
				marker := "  "
				if e.Definition.ID == m.selected[2] {
					marker = "> "
				}
				body += fmt.Sprintf("%s%s  %s  [%s]\n", marker, Clean(e.Definition.Name), Clean(e.Definition.Version), Clean(e.Definition.ID))
			}
		}
	}
	if content, handled := m.userContent(); handled {
		body = content
	}
	if !m.loaded {
		body = "Connecting to node-agent..."
	}

	rendered := lipgloss.NewStyle().Width(max(10, m.width-2)).Render(body)
	m.selectedRow = -1
	for row, line := range strings.Split(rendered, "\n") {
		if strings.HasPrefix(line, "> ") {
			m.selectedRow = row
			break
		}
	}
	m.viewport.SetContent(rendered)
}
func (m tuiModel) View() tea.View {
	status := "connecting"
	if m.loaded {
		status = "disconnected"
		if m.connected {
			status = "connected"
		}
	}
	header := fmt.Sprintf("Kumori node-agent | %s | %s", Clean(m.snapshot.NodeID), status)
	tabs := []string{"1 Overview", "2 Workloads", "3 Catalog", "4 Users"}
	tabs[m.tab] = "[" + tabs[m.tab] + "]"
	footer := "Tab/1-4: view  Arrows: select/scroll  PgUp/PgDn: scroll\nq/Ctrl+C: quit"
	if m.tab == 1 {
		footer += "  s: stop  Enter: details"
	}
	if m.tab == 2 {
		footer += "  /: search  u: user  Enter: launch"
	}
	if m.tab == 3 {
		footer += "  n: new  e: name  a: archive  Enter: use"
	}
	if m.mode != "" {
		footer = "Enter: confirm  Esc: cancel  Ctrl+C: quit"
	}
	if m.pending {
		footer = "Waiting for daemon acknowledgement; Ctrl+C exits without stopping games."
	}
	message := Clean(m.message)
	if message == "" {
		message = "Closing this interface leaves games running."
	}
	content := header + "\n" + strings.Join(tabs, " | ") + "\n\n" + m.viewport.View() + "\n\n" + lipgloss.NewStyle().Width(max(10, m.width-2)).MaxHeight(2).Render(message) + "\n" + footer
	view := tea.NewView(lipgloss.NewStyle().MaxWidth(max(1, m.width)).MaxHeight(max(1, m.height)).Render(content))
	view.AltScreen = true
	return view
}
func percent(v *float64) string {
	if v == nil {
		return "unavailable"
	}
	return fmt.Sprintf("%.1f%%", *v)
}
func bytesValue(v *uint64) string {
	if v == nil {
		return "unavailable"
	}
	return fmt.Sprintf("%.2f GiB", float64(*v)/(1<<30))
}
func diskText(d agent.Disk) string {
	if d.Error != "" {
		return "unavailable (" + Clean(d.Error) + ")"
	}
	return fmt.Sprintf("%.2f / %.2f GiB free", float64(d.Available)/(1<<30), float64(d.Total)/(1<<30))
}
func SnapshotText(s agent.Snapshot) string {
	inventory := "ready"
	if !s.Inventory.Ready {
		inventory = "unavailable: " + Clean(s.Inventory.Reason)
	}
	age := "not sampled"
	if !s.Report.Observed.IsZero() {
		age = fmt.Sprintf("%s ago", time.Since(s.Report.Observed).Round(time.Second))
		if time.Since(s.Report.Observed) > time.Duration(max(15, 3*s.Report.SampleIntervalSeconds))*time.Second {
			age += " (stale)"
		}
	}
	text := fmt.Sprintf("Node: %s\nInventory: %s\nMetrics: %s\n\nCPU: %d cores, %s utilization\nRAM: %s available / %s total\nPlayer storage: %s\nDocker storage: %s\n", Clean(s.NodeID), inventory, age, s.Report.CPUCores, percent(s.Report.CPUPercent), bytesValue(s.Report.MemoryAvailable), bytesValue(s.Report.MemoryTotal), diskText(s.Report.PlayerDisk), diskText(s.Report.DockerDisk))
	for _, gpu := range s.Report.GPUs {
		text += fmt.Sprintf("GPU: %s [%s] %s, VRAM %s / %s used\n", Clean(gpu.Name), Clean(gpu.PCI), percent(gpu.Utilization), bytesValue(gpu.MemoryUsed), bytesValue(gpu.MemoryTotal))
		if gpu.Error != "" {
			text += "  " + Clean(gpu.Error) + "\n"
		}
	}
	keys := make([]string, 0, len(s.Report.Checks))
	for key := range s.Report.Checks {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	for _, key := range keys {
		check, ok := s.Report.Checks[key]
		if ok && !check.Ready {
			text += "Check " + key + ": " + Clean(check.Reason) + "\n"
		}
	}
	if s.CatalogError != "" {
		text += "Catalog: " + Clean(s.CatalogError) + "\n"
	}
	if s.Report.CPUError != "" {
		text += "CPU sample: " + Clean(s.Report.CPUError) + "\n"
	}
	if s.Report.MemoryError != "" {
		text += "RAM sample: " + Clean(s.Report.MemoryError) + "\n"
	}
	text += fmt.Sprintf("\nWorkloads: %d (including retained outcomes)\n", len(s.Workloads))
	for _, w := range s.Workloads {
		text += fmt.Sprintf("%s  %s/%s  %s\n", w.ID, Clean(w.UserID), Clean(w.Entry.Definition.ID), w.State)
		display := w.EffectiveDisplay()
		text += fmt.Sprintf("  Display: %dx%d @ %d FPS\n", display.Width, display.Height, display.FPS)
		if w.AgentURL != "" {
			text += "  Agent: " + Clean(w.AgentURL) + "\n"
		}
		if w.Diagnostic != "" {
			text += "  " + Clean(w.Diagnostic) + "\n"
		}
	}
	return text
}
func WorkloadText(w agent.Workload) string {
	text := fmt.Sprintf("Workload: %s\nState: %s\nUser: %s\nGame: %s (%s)\n", w.ID, w.State, Clean(w.UserID), Clean(w.Entry.Definition.Name), Clean(w.Entry.Definition.Version))
	display := w.EffectiveDisplay()
	text += fmt.Sprintf("Display: %dx%d @ %d FPS\n", display.Width, display.Height, display.FPS)
	if w.AgentURL != "" {
		text += "Agent: " + Clean(w.AgentURL) + "\nUse this address in the configuration A viewer on this host.\n"
	}
	if w.Reason != "" {
		text += "Reason: " + Clean(w.Reason) + "\n"
	}
	if w.Diagnostic != "" {
		text += "Details: " + Clean(w.Diagnostic) + "\n"
	}
	if w.Forced {
		text += "Container required forced termination.\n"
	}
	return text
}

func (m *tuiModel) scrollSelection() {
	row := m.selectedRow
	if row >= 0 && (row < m.viewport.YOffset() || row >= m.viewport.YOffset()+m.viewport.Height()) {
		m.viewport.SetYOffset(max(0, row-1))
	}
}
