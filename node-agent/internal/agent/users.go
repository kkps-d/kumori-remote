package agent

import (
	"fmt"
	"sort"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// User IDs own save volumes; display names may change without moving player data.
type User struct {
	ID          string    `json:"userId"`
	DisplayName string    `json:"displayName"`
	Archived    bool      `json:"archived"`
	Created     time.Time `json:"createdAt"`
	Updated     time.Time `json:"updatedAt"`
}
type UserUpdate struct {
	DisplayName *string `json:"displayName,omitempty"`
	Archived    *bool   `json:"archived,omitempty"`
}

func displayName(value string) (string, error) {
	value = strings.TrimSpace(value)
	if value == "" || !utf8.ValidString(value) || utf8.RuneCountInString(value) > 100 {
		return "", fmt.Errorf("display name must contain 1–100 characters")
	}
	for _, r := range value {
		if unicode.IsControl(r) {
			return "", fmt.Errorf("display name cannot contain control characters")
		}
	}
	return value, nil
}
func userList(users map[string]User) []User {
	result := make([]User, 0, len(users))
	for _, u := range users {
		result = append(result, u)
	}
	sort.Slice(result, func(i, j int) bool {
		left, right := strings.ToLower(result[i].DisplayName), strings.ToLower(result[j].DisplayName)
		if left == right {
			return result[i].ID < result[j].ID
		}
		return left < right
	})
	return result
}
func (m *Manager) Users() []User { m.mu.Lock(); defer m.mu.Unlock(); return userList(m.state.Users) }
func (m *Manager) CreateUser(id, name string) (User, error) {
	if !ValidID(id) {
		return User{}, fmt.Errorf("user ID must use 1–80 letters, numbers, periods, underscores or hyphens and start with a letter or number")
	}
	if strings.TrimSpace(name) == "" {
		name = id
	}
	name, err := displayName(name)
	if err != nil {
		return User{}, err
	}
	now := time.Now().UTC()
	user := User{ID: id, DisplayName: name, Created: now, Updated: now}
	err = m.change(func(s *State) error {
		if _, exists := s.Users[id]; exists {
			return fmt.Errorf("user ID already exists; restore it if archived")
		}
		s.Users[id] = user
		return nil
	})
	return user, err
}
func (m *Manager) UpdateUser(id string, update UserUpdate) (User, error) {
	if update.DisplayName == nil && update.Archived == nil {
		return User{}, fmt.Errorf("provide a display name or archived state")
	}
	var name string
	var err error
	if update.DisplayName != nil {
		name, err = displayName(*update.DisplayName)
		if err != nil {
			return User{}, err
		}
	}
	var result User
	err = m.change(func(s *State) error {
		user, exists := s.Users[id]
		if !exists {
			return fmt.Errorf("unknown user ID")
		}
		if update.Archived != nil && *update.Archived {
			for _, w := range s.Workloads {
				if w.UserID == id && !w.Terminal() {
					return fmt.Errorf("stop this user's workloads and wait for cleanup before archiving")
				}
			}
		}
		if update.DisplayName != nil {
			user.DisplayName = name
		}
		if update.Archived != nil {
			user.Archived = *update.Archived
		}
		user.Updated = time.Now().UTC()
		s.Users[id] = user
		result = user
		return nil
	})
	return result, err
}
