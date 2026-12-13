package operator

import (
	"fmt"
	"strconv"
	"strings"

	"charm.land/bubbles/v2/textinput"
	tea "charm.land/bubbletea/v2"
	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
)

func (m *tuiModel) resetLaunchDisplay() {
	defaults := m.launchEntry.Definition.Launch
	values := []int{defaults.Width, defaults.Height, defaults.FPS}
	for i, value := range values {
		input := textinput.New()
		input.CharLimit = 6
		input.Placeholder = strconv.Itoa(value)
		input.SetWidth(12)
		m.displayInputs[i] = input
	}
	m.focusLaunchDisplay(3)
}
func (m *tuiModel) focusLaunchDisplay(index int) tea.Cmd {
	m.displayFocus = index
	for i := range m.displayInputs {
		m.displayInputs[i].Blur()
	}
	if index < 3 {
		return m.displayInputs[index].Focus()
	}
	return nil
}
func (m tuiModel) displayOverrides() (*agent.DisplayOverrides, error) {
	overrides := &agent.DisplayOverrides{}
	targets := []**int{&overrides.Width, &overrides.Height, &overrides.FPS}
	labels := []string{"width", "height", "fps"}
	provided := false
	for i, target := range targets {
		value := strings.TrimSpace(m.displayInputs[i].Value())
		if value == "" {
			continue
		}
		number, err := strconv.Atoi(value)
		if err != nil {
			return nil, fmt.Errorf("display %s must be a whole number, or blank for the catalog default", labels[i])
		}
		*target = &number
		provided = true
	}
	if err := overrides.Validate(); err != nil {
		return nil, err
	}
	if !provided {
		return nil, nil
	}
	return overrides, nil
}
func (m tuiModel) launchKeys(msg tea.KeyPressMsg) (tuiModel, tea.Cmd, bool) {
	if m.pending {
		return m, nil, true
	}
	switch key := msg.String(); key {
	case "esc":
		m.mode = ""
		for i := range m.displayInputs {
			m.displayInputs[i].Blur()
		}
		m.renderContent()
		return m, nil, true
	case "u":
		m.openUserPicker(true)
		return m, nil, true
	case "r":
		m.resetLaunchDisplay()
		m.message = "Using catalog display defaults."
		m.renderContent()
		m.scrollSelection()
		return m, nil, true
	case "tab", "shift+tab", "up", "down":
		index := m.displayFocus
		if key == "shift+tab" || key == "up" {
			index = (index + 3) % 4
		} else {
			index = (index + 1) % 4
		}
		cmd := m.focusLaunchDisplay(index)
		m.renderContent()
		m.scrollSelection()
		return m, cmd, true
	case "pgup", "pgdown":
		var cmd tea.Cmd
		m.viewport, cmd = m.viewport.Update(msg)
		return m, cmd, true
	case "enter":
		if m.displayFocus < 3 {
			cmd := m.focusLaunchDisplay(m.displayFocus + 1)
			m.renderContent()
			m.scrollSelection()
			return m, cmd, true
		}
		overrides, err := m.displayOverrides()
		if err != nil {
			m.message = err.Error()
			m.renderContent()
			return m, nil, true
		}
		user, ok := m.user(m.lastUser)
		if !ok || user.Archived {
			m.openUserPicker(true)
			m.message = "Choose an active user before launching."
			return m, nil, true
		}
		if !m.connected {
			m.message = "Reconnect to the daemon before launching."
			return m, nil, true
		}
		m.pending = true
		request := NewCommand(NewID())
		request.UserID = user.ID
		request.SoftwareID = m.launchEntry.Definition.ID
		request.SoftwareVersion = m.launchEntry.Definition.Version
		request.Display = overrides
		m.message = "Submitting launch..."
		m.renderContent()
		return m, func() tea.Msg { r, err := m.client.Play(m.ctx, request); return actionMsg{r, err} }, true
	}
	if m.displayFocus < 3 {
		var cmd tea.Cmd
		m.displayInputs[m.displayFocus], cmd = m.displayInputs[m.displayFocus].Update(msg)
		m.message = ""
		m.renderContent()
		m.scrollSelection()
		return m, cmd, true
	}
	return m, nil, true
}
func (m tuiModel) launchDisplayContent() string {
	label := "No active user selected"
	if user, ok := m.user(m.lastUser); ok && !user.Archived {
		label = userLabel(user)
	}
	body := fmt.Sprintf("Launch %s (%s)\nUser: %s\n\nDisplay overrides (blank = catalog default)\n", Clean(m.launchEntry.Definition.Name), Clean(m.launchEntry.Definition.Version), label)
	for i, name := range []string{"Width (px)", "Height (px)", "FPS"} {
		marker := "  "
		if i == m.displayFocus {
			marker = "> "
		}
		body += fmt.Sprintf("%s%-12s %s\n", marker, name, m.displayInputs[i].View())
	}
	overrides, err := m.displayOverrides()
	if err == nil {
		var display agent.DisplaySettings
		display, err = agent.ResolveDisplay(m.launchEntry.Definition.Launch, overrides)
		if err == nil {
			body += fmt.Sprintf("\nEffective: %dx%d @ %d FPS\n", display.Width, display.Height, display.FPS)
		}
	}
	if err != nil {
		body += "\n" + err.Error() + "\n"
	}
	marker := "  "
	if m.displayFocus == 3 {
		marker = "> "
	}
	body += marker + "Launch\n\nTab/Shift+Tab: fields    Enter: next/launch\nu: user    r: defaults    Esc: cancel\nRunning games keep their current display settings."
	return body
}
