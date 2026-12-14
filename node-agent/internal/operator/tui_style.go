package operator

import (
	"fmt"
	"image/color"
	"os"
	"strings"
	"time"

	"charm.land/bubbles/v2/textinput"
	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/ansi"
)

type terminalPalette struct {
	enabled     bool
	accent      color.Color
	muted       color.Color
	border      color.Color
	selection   color.Color
	onSelection color.Color
	good        color.Color
	warning     color.Color
	danger      color.Color
}

func (m tuiModel) palette() terminalPalette {
	_, noColor := os.LookupEnv("NO_COLOR")
	p := terminalPalette{enabled: !noColor && os.Getenv("TERM") != "dumb"}
	choose := lipgloss.LightDark(m.darkBackground)
	p.accent = choose(lipgloss.Color("#1b6877"), lipgloss.Color("#81c8ce"))
	p.muted = choose(lipgloss.Color("#596166"), lipgloss.Color("#93a4b8"))
	p.border = choose(lipgloss.Color("#a2b1ba"), lipgloss.Color("#40566b"))
	p.selection = choose(lipgloss.Color("#cde5ed"), lipgloss.Color("#193e50"))
	p.onSelection = choose(lipgloss.Color("#143e4b"), lipgloss.Color("#e8f4f7"))
	p.good = choose(lipgloss.Color("#246b45"), lipgloss.Color("#9bd0b0"))
	p.warning = choose(lipgloss.Color("#805b13"), lipgloss.Color("#eed286"))
	p.danger = choose(lipgloss.Color("#ad3540"), lipgloss.Color("#f29aa2"))
	return p
}
func (p terminalPalette) ink(c color.Color) lipgloss.Style {
	style := lipgloss.NewStyle()
	if p.enabled {
		style = style.Foreground(c)
	}
	return style
}
func (p terminalPalette) heading(s string) string {
	style := p.ink(p.accent)
	if p.enabled {
		style = style.Bold(true)
	}
	return style.Render(s)
}
func (p terminalPalette) dim(s string) string { return p.ink(p.muted).Render(s) }
func (p terminalPalette) selected(s string, width int) string {
	style := lipgloss.NewStyle().Width(width)
	if p.enabled {
		style = style.Foreground(p.onSelection).Background(p.selection).Bold(true)
	}
	return style.Render(s)
}
func fitTerminal(s string, width int) string { return ansi.Truncate(s, max(1, width), "…") }
func padTerminal(s string, width int) string {
	s = fitTerminal(s, width)
	return s + strings.Repeat(" ", max(0, width-ansi.StringWidth(s)))
}
func (m tuiModel) bodyWidth() int  { return max(10, m.width-6) }
func (m tuiModel) bodyHeight() int { return max(1, m.height-7) }
func (m *tuiModel) styleInputs() {
	p := m.palette()
	styles := textinput.Styles{}
	styles.Focused.Text = p.ink(p.onSelection)
	styles.Focused.Placeholder = p.ink(p.muted)
	styles.Blurred.Text = lipgloss.NewStyle()
	styles.Blurred.Placeholder = p.ink(p.muted)
	if p.enabled {
		styles.Cursor.Color = p.accent
	}
	m.input.Prompt = ""
	m.input.SetStyles(styles)
	for i := range m.displayInputs {
		m.displayInputs[i].Prompt = ""
		m.displayInputs[i].SetStyles(styles)
	}
}
func (m tuiModel) presentBody(body string) string {
	p := m.palette()
	wrapped := lipgloss.NewStyle().Width(m.bodyWidth()).Render(body)
	lines := strings.Split(wrapped, "\n")
	for i, line := range lines {
		plain := ansi.Strip(line)
		switch {
		case strings.HasPrefix(plain, "> "):
			if list, detail, split := strings.Cut(line, " │ "); split {
				lines[i] = p.selected(list, ansi.StringWidth(list)) + " │ " + detail
			} else {
				lines[i] = p.selected(line, m.bodyWidth())
			}
		case i == 0, strings.HasPrefix(plain, "Selected "), plain == "Node health", plain == "Resources", plain == "Graphics", plain == "Workloads":
			lines[i] = p.heading(line)
		case strings.HasPrefix(plain, "display "), strings.HasPrefix(plain, "Catalog unavailable:"):
			lines[i] = p.ink(p.danger).Render(line)
		case strings.Contains(plain, "[failed]"):
			lines[i] = p.ink(p.danger).Render(line)
		case strings.HasPrefix(plain, "Enter:"), strings.HasPrefix(plain, "Tab/"), strings.HasPrefix(plain, "u: user"), strings.HasPrefix(plain, "Running games"), strings.Contains(plain, "[stopped]"), strings.Contains(plain, "(archived)"):
			lines[i] = p.dim(line)
		}
	}
	return strings.Join(lines, "\n")
}
func (m tuiModel) panelTitle() string {
	switch m.mode {
	case "launch":
		return "Launch game"
	case "pick-user":
		return "Choose player"
	case "user-id", "user-name":
		return "Create user"
	case "user-edit":
		return "Edit display name"
	case "user-archive":
		return "User availability"
	case "stop":
		return "Confirm stop"
	case "details":
		return "Workload details"
	}
	return []string{"Live resources", "Game sessions", "Software library", "Local users"}[m.tab]
}
func (m tuiModel) frame(body string) string {
	p := m.palette()
	edge := p.border
	if m.mode != "" {
		edge = p.accent
	}
	if m.mode == "stop" || m.mode == "user-archive" && !m.managedUser.Archived {
		edge = p.danger
	}
	border := p.ink(edge)
	width := m.bodyWidth()
	title := "─ " + m.panelTitle() + " "
	top := "╭" + title + strings.Repeat("─", max(0, width+2-ansi.StringWidth(title))) + "╮"
	lines := []string{" " + border.Render(top)}
	for _, line := range strings.Split(body, "\n") {
		lines = append(lines, " "+border.Render("│ ")+padTerminal(line, width)+border.Render(" │"))
	}
	bottom := strings.Repeat("─", width+2)
	if m.viewport.TotalLineCount() > m.viewport.Height() {
		scroll := fmt.Sprintf(" PgUp/PgDn · %d%% ", int(m.viewport.ScrollPercent()*100))
		bottom = strings.Repeat("─", max(0, width+2-ansi.StringWidth(scroll))) + scroll
	}
	lines = append(lines, " "+border.Render("╰"+bottom+"╯"))
	return strings.Join(lines, "\n")
}
func (m tuiModel) header() string {
	p := m.palette()
	brand := p.heading("KUMORI")
	status := "CONNECTING"
	statusColor := p.warning
	if m.loaded {
		status = "OFFLINE"
		statusColor = p.danger
		if m.connected {
			status = "CONNECTED"
			statusColor = p.good
		}
	}
	node := Clean(m.snapshot.NodeID)
	if node == "" {
		node = "local node"
	}
	right := fitTerminal(node, max(10, m.width/3)) + "  " + p.ink(statusColor).Render(status)
	left := brand + "  " + p.dim("node console")
	left = fitTerminal(left, max(1, m.width-4-ansi.StringWidth(right)))
	line := " " + left + strings.Repeat(" ", max(1, m.width-2-ansi.StringWidth(left)-ansi.StringWidth(right))) + right
	tabs := []string{"1 Overview", "2 Workloads", "3 Catalog", "4 Users"}
	for i, tab := range tabs {
		if i == m.tab {
			if p.enabled {
				tabs[i] = p.selected(" "+tab+" ", len(tab)+2)
			} else {
				tabs[i] = "[" + tab + "]"
			}
		} else {
			tabs[i] = p.dim(" " + tab + " ")
		}
	}
	return fitTerminal(line, m.width) + "\n " + strings.Join(tabs, " ")
}
func (m tuiModel) footer() string {
	p := m.palette()
	message := Clean(m.message)
	if message == "" {
		inventory := "Inventory pending"
		if m.snapshot.Inventory.Ready {
			inventory = "Inventory ready"
		}
		age := "metrics pending"
		if !m.snapshot.Report.Observed.IsZero() {
			age = fmt.Sprintf("metrics %s ago", time.Since(m.snapshot.Report.Observed).Round(time.Second))
			if m.metricsStale() {
				age += " (stale)"
			}
		}
		message = inventory + "  ·  " + age
	}
	messageStyle := p.ink(p.muted)
	lower := strings.ToLower(message)
	if m.pending {
		messageStyle = p.ink(p.warning)
	} else if strings.Contains(lower, "not confirmed") || strings.Contains(lower, "disconnected") || strings.HasPrefix(lower, "display ") {
		messageStyle = p.ink(p.danger)
	}
	hints := [][2]string{{"Tab/1-4", "views"}, {"↑/↓", "scroll"}, {"PgUp/PgDn", "page"}, {"q", "quit"}}
	switch m.tab {
	case 1:
		hints = [][2]string{{"Enter", "details"}, {"s", "stop"}, {"↑/↓", "select"}, {"Tab", "views"}, {"q", "quit"}}
	case 2:
		hints = [][2]string{{"u", "user"}, {"/", "search"}, {"Enter", "launch"}, {"↑/↓", "select"}, {"Tab", "views"}, {"q", "quit"}}
	case 3:
		archive := "archive"
		if user, ok := m.user(m.selected[3]); ok && user.Archived {
			archive = "restore"
		}
		hints = [][2]string{{"n", "new"}, {"e", "name"}, {"a", archive}, {"Enter", "use"}, {"Tab", "views"}, {"q", "quit"}}
	}
	switch m.mode {
	case "launch":
		hints = [][2]string{{"Tab", "field"}, {"Enter", "next/launch"}, {"u", "user"}, {"r", "defaults"}, {"Esc", "cancel"}}
	case "pick-user":
		hints = [][2]string{{"↑/↓", "select"}, {"Enter", "use"}, {"n", "new"}, {"Esc", "cancel"}}
	case "user-id", "user-name", "user-edit", "search":
		hints = [][2]string{{"Enter", "confirm"}, {"Esc", "cancel"}, {"Ctrl+C", "quit"}}
	case "stop", "user-archive":
		hints = [][2]string{{"Enter/y", "confirm"}, {"Esc/n", "cancel"}, {"Ctrl+C", "quit"}}
	case "details":
		hints = [][2]string{{"Esc", "back"}, {"s", "stop"}, {"PgUp/PgDn", "scroll"}, {"q", "quit"}}
	}
	if m.pending {
		hints = [][2]string{{"...", "waiting for daemon"}, {"Ctrl+C", "close interface"}}
	}
	parts := []string{}
	for _, hint := range hints {
		parts = append(parts, p.heading(hint[0])+" "+p.dim(hint[1]))
	}
	return " " + messageStyle.Render(fitTerminal(message, m.width-2)) + "\n " + fitTerminal(strings.Join(parts, "   "), m.width-2)
}
