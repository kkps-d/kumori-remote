package operator

import (
	"fmt"
	"sort"
	"strings"

	tea "charm.land/bubbletea/v2"
	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
)

type userActionMsg struct {
	user    agent.User
	message string
	err     error
}

func (m tuiModel) activeUsers() []agent.User {
	users := []agent.User{}
	for _, u := range m.snapshot.Users {
		if !u.Archived {
			users = append(users, u)
		}
	}
	return users
}
func (m tuiModel) user(id string) (agent.User, bool) {
	for _, u := range m.snapshot.Users {
		if u.ID == id {
			return u, true
		}
	}
	return agent.User{}, false
}
func userLabel(u agent.User) string { return Clean(u.DisplayName) + " [" + Clean(u.ID) + "]" }
func (m *tuiModel) ensureCatalogUser() {
	if m.lastUser != "" {
		if u, exists := m.user(m.lastUser); !exists || u.Archived {
			m.lastUser = ""
		}
	}
}
func (m *tuiModel) openUserPicker(launch bool) {
	m.mode = "pick-user"
	for i := range m.displayInputs {
		m.displayInputs[i].Blur()
	}
	m.pickerLaunch = launch
	m.pickerID = m.lastUser
	m.ensurePickerSelection()
	m.viewport.GotoTop()
	m.renderContent()
	m.scrollSelection()
}
func (m *tuiModel) startUserCreate() tea.Cmd {
	m.tab = 3
	m.mode = "user-id"
	m.input.CharLimit = 80
	m.input.Placeholder = "stable-user-id"
	m.input.SetValue("")
	m.message = ""
	m.viewport.GotoTop()
	m.renderContent()
	return m.input.Focus()
}
func (m tuiModel) activeWorkloads(user string) int {
	count := 0
	for _, w := range m.snapshot.Workloads {
		if w.UserID == user && !w.Terminal() {
			count++
		}
	}
	return count
}
func (m *tuiModel) applyUser(user agent.User) {
	found := false
	for i, u := range m.snapshot.Users {
		if u.ID == user.ID {
			m.snapshot.Users[i] = user
			found = true
			break
		}
	}
	if !found {
		m.snapshot.Users = append(m.snapshot.Users, user)
	}
	sort.Slice(m.snapshot.Users, func(i, j int) bool {
		a, b := m.snapshot.Users[i], m.snapshot.Users[j]
		if strings.EqualFold(a.DisplayName, b.DisplayName) {
			return a.ID < b.ID
		}
		return strings.ToLower(a.DisplayName) < strings.ToLower(b.DisplayName)
	})
}
func (m tuiModel) userKeys(msg tea.KeyPressMsg) (tuiModel, tea.Cmd, bool) {
	key := msg.String()
	if m.mode == "search" {
		return m, nil, false
	}
	switch m.mode {
	case "pick-user":
		switch key {
		case "esc":
			m.mode = ""
			m.renderContent()
			return m, nil, true
		case "q":
			return m, tea.Quit, true
		case "n":
			if m.connected {
				cmd := m.startUserCreate()
				return m, cmd, true
			}
			return m, nil, true
		case "up", "k", "down", "j":
			users := m.activeUsers()
			index := 0
			for i, u := range users {
				if u.ID == m.pickerID {
					index = i
				}
			}
			if key == "up" || key == "k" {
				index--
			} else {
				index++
			}
			if len(users) > 0 {
				m.pickerID = users[max(0, min(index, len(users)-1))].ID
			}
			m.renderContent()
			m.scrollSelection()
			return m, nil, true
		case "enter":
			if u, ok := m.user(m.pickerID); ok && !u.Archived {
				m.lastUser = u.ID
				m.mode = ""
				if m.pickerLaunch {
					m.mode = "launch"
					m.focusLaunchDisplay(3)
				}
				m.viewport.GotoTop()
				m.renderContent()
				m.scrollSelection()
			}
			return m, nil, true
		}
		if key == "pgup" || key == "pgdown" {
			var cmd tea.Cmd
			m.viewport, cmd = m.viewport.Update(msg)
			return m, cmd, true
		}
		return m, nil, true
	case "launch":
		return m.launchKeys(msg)
	case "user-id", "user-name", "user-edit":
		if m.pending {
			return m, nil, true
		}
		if key == "esc" {
			m.mode = ""
			m.input.Blur()
			m.renderContent()
			return m, nil, true
		}
		if key == "enter" {
			if !m.connected {
				m.message = "Reconnect before changing users."
				return m, nil, true
			}
			value := strings.TrimSpace(m.input.Value())
			if m.mode == "user-id" {
				if !agent.ValidID(value) {
					m.message = "Use 1-80 letters, numbers, periods, underscores or hyphens; start with a letter or number."
					return m, nil, true
				}
				if _, exists := m.user(value); exists {
					m.message = "This ID already exists. Select it in Users, or restore it if archived."
					return m, nil, true
				}
				m.newUserID = value
				m.mode = "user-name"
				m.input.CharLimit = 100
				m.input.Placeholder = "display name"
				m.input.SetValue(value)
				m.renderContent()
				return m, nil, true
			}
			if value == "" {
				m.message = "Enter a display name."
				return m, nil, true
			}
			m.pending = true
			if m.mode == "user-name" {
				id := m.newUserID
				return m, func() tea.Msg {
					u, err := m.client.CreateUser(m.ctx, id, value)
					return userActionMsg{u, "Created user " + id + ". Enter selects it for Catalog.", err}
				}, true
			}
			id := m.managedUser.ID
			return m, func() tea.Msg {
				u, err := m.client.UpdateUser(m.ctx, id, agent.UserUpdate{DisplayName: &value})
				return userActionMsg{u, "Updated display name; user ID and saves are unchanged.", err}
			}, true
		}
		var cmd tea.Cmd
		m.input, cmd = m.input.Update(msg)
		m.renderContent()
		return m, cmd, true
	case "user-archive":
		if m.pending {
			return m, nil, true
		}
		switch key {
		case "esc", "n":
			m.mode = ""
			m.renderContent()
			return m, nil, true
		case "enter", "y":
			if !m.connected {
				return m, nil, true
			}
			m.pending = true
			id := m.managedUser.ID
			archived := !m.managedUser.Archived
			return m, func() tea.Msg {
				u, err := m.client.UpdateUser(m.ctx, id, agent.UserUpdate{Archived: &archived})
				return userActionMsg{u, "Updated user availability. Saved data is retained.", err}
			}, true
		}
		return m, nil, true
	}
	if m.tab == 2 && key == "u" {
		m.openUserPicker(false)
		return m, nil, true
	}
	if m.tab != 3 {
		return m, nil, false
	}
	switch key {
	case "n":
		if m.connected {
			cmd := m.startUserCreate()
			return m, cmd, true
		}
		m.message = "Reconnect before creating a user."
		return m, nil, true
	case "enter":
		u, exists := m.user(m.selected[3])
		if exists && !u.Archived {
			m.lastUser = u.ID
			m.tab = 2
			m.mode = ""
			m.ensureSelection()
			m.viewport.GotoTop()
			m.renderContent()
		} else {
			m.message = "Restore this user before selecting it for Catalog."
		}
		return m, nil, true
	case "e", "a":
		if !m.connected {
			m.message = "Reconnect before changing users."
			return m, nil, true
		}
		u, exists := m.user(m.selected[3])
		if !exists {
			return m, nil, true
		}
		m.managedUser = u
		m.message = ""
		m.viewport.GotoTop()
		if key == "e" {
			m.mode = "user-edit"
			m.input.CharLimit = 100
			m.input.SetValue(u.DisplayName)
			m.renderContent()
			return m, m.input.Focus(), true
		}
		if !u.Archived && m.activeWorkloads(u.ID) > 0 {
			m.message = "Stop this user's workloads and wait for cleanup before archiving."
			return m, nil, true
		}
		m.mode = "user-archive"
		m.renderContent()
		return m, nil, true
	}
	return m, nil, false
}
func (m tuiModel) userContent() (string, bool) {
	switch m.mode {
	case "pick-user":
		body := "Choose a user ID\n\n"
		users := m.activeUsers()
		if len(users) == 0 {
			body += "No active users. Press n to create one in Users.\n"
		}
		for _, u := range users {
			marker := "  "
			if u.ID == m.pickerID {
				marker = "> "
			}
			body += marker + userLabel(u) + "\n"
		}
		body += "\nEnter: select    n: new user    Esc: cancel"
		return body, true
	case "launch":
		return m.launchDisplayContent(), true
	case "user-id":
		return "Create user\n\nStable user ID (cannot be renamed)\n" + m.input.View() + "\n\nEnter: choose display name    Esc: cancel", true
	case "user-name":
		return "Create user\n\nUser ID: " + m.newUserID + "\nDisplay name\n" + m.input.View() + "\n\nEnter: create    Esc: cancel", true
	case "user-edit":
		return "Edit display name\n\nUser ID: " + Clean(m.managedUser.ID) + "\n" + m.input.View() + "\n\nThe user ID and saved data stay unchanged.\nEnter: save    Esc: cancel", true
	case "user-archive":
		verb := "Archive"
		if m.managedUser.Archived {
			verb = "Restore"
		}
		return verb + " " + userLabel(m.managedUser) + "?\n\nArchiving hides this ID from the Catalog picker and blocks new launches.\nRestoring makes the same ID and saves available again.\nNo containers, save volumes or workload records are deleted.\n\nEnter/y: confirm    Esc/n: cancel", true
	}
	if m.tab != 3 {
		return "", false
	}
	body := "User IDs\n\n"
	if len(m.snapshot.Users) == 0 {
		return body + "No users yet. Press n to create your first user.", true
	}
	for _, u := range m.snapshot.Users {
		marker := "  "
		if u.ID == m.selected[3] {
			marker = "> "
		}
		status := "active"
		if u.Archived {
			status = "archived"
		}
		body += fmt.Sprintf("%s%s  (%s)\n", marker, userLabel(u), status)
	}
	if u, ok := m.user(m.selected[3]); ok {
		body += fmt.Sprintf("\nUser ID: %s\nDisplay name: %s\nActive workloads: %d\n", Clean(u.ID), Clean(u.DisplayName), m.activeWorkloads(u.ID))
	}
	body += "\nEnter: use in Catalog    n: new    e: edit name    a: archive/restore"
	return body, true
}

func (m *tuiModel) ensurePickerSelection() {
	users := m.activeUsers()
	for _, u := range users {
		if u.ID == m.pickerID {
			return
		}
	}
	m.pickerID = ""
	if len(users) > 0 {
		m.pickerID = users[0].ID
	}
}
