package agent

import (
	"context"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"fmt"
	"math/big"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
)

const (
	maxLobbies      = 32
	maxLobbyMembers = 16
	emptyLobbyGrace = 5 * time.Minute
)

var lobbyCodePattern = regexp.MustCompile(`^[A-Z0-9]{3}-[A-Z0-9]{3}$`)

type Lobby struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	Code         string `json:"code"`
	PasswordHash string `json:"passwordHash,omitempty"`
	PasswordSalt string `json:"passwordSalt,omitempty"`
	// A true value records a departure whose network detachment is pending.
	Members   map[string]bool `json:"members"`
	ExpiresAt time.Time       `json:"expiresAt,omitzero"`
}

type LobbyRuntime interface {
	PrepareLobby(context.Context, string) error
	DetachLobby(context.Context, Workload) error
	RemoveLobby(context.Context, string) error
}

func (m *Manager) LobbiesEnabled() bool {
	_, supported := m.runtime.(LobbyRuntime)
	return m.config.LobbyNetwork != nil && supported
}

func validLobbyName(name string) bool {
	return utf8.ValidString(name) && name == strings.TrimSpace(name) && name != "" &&
		utf8.RuneCountInString(name) <= 60 && strings.IndexFunc(name, unicode.IsControl) < 0
}

func validateLobbies(state State) error {
	players := map[string]bool{}
	codes := map[string]bool{}
	if len(state.Lobbies) > maxLobbies {
		return fmt.Errorf("invalid persisted lobby count")
	}
	for id, room := range state.Lobbies {
		if !ValidID(id) || id != room.ID || !lobbyCodePattern.MatchString(room.Code) || codes[room.Code] ||
			!validLobbyName(room.Name) || len(room.Members) > maxLobbyMembers || room.Members == nil ||
			(len(room.Members) == 0) == room.ExpiresAt.IsZero() {
			return fmt.Errorf("invalid persisted lobby")
		}
		hash, hashErr := hex.DecodeString(room.PasswordHash)
		salt, saltErr := hex.DecodeString(room.PasswordSalt)
		if hashErr != nil || saltErr != nil || !((len(hash) == 0 && len(salt) == 0) || (len(hash) == 32 && len(salt) == 16)) {
			return fmt.Errorf("invalid persisted lobby password")
		}
		codes[room.Code] = true
		for id := range room.Members {
			if !ValidID(id) || players[id] {
				return fmt.Errorf("invalid persisted lobby member")
			}
			players[id] = true
		}
	}
	for _, workload := range state.Workloads {
		if workload.LobbyID == "" {
			if workload.LobbyDetached {
				return fmt.Errorf("invalid persisted lobby detachment")
			}
			continue
		}
		_, member := state.Lobbies[workload.LobbyID].Members[workload.UserID]
		if !ValidID(workload.LobbyID) || !workload.Terminal() && !workload.LobbyDetached && !member {
			return fmt.Errorf("invalid persisted workload lobby")
		}
	}
	return nil
}

func playerLobby(rooms map[string]Lobby, id string) (Lobby, bool) {
	for _, room := range rooms {
		if _, ok := room.Members[id]; ok {
			return room, true
		}
	}
	return Lobby{}, false
}

func newLobbyCode(rooms map[string]Lobby) (string, error) {
	const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
	for {
		code := []byte("XXX-XXX")
		for i := range code {
			if i == 3 {
				continue
			}
			index, err := rand.Int(rand.Reader, big.NewInt(int64(len(alphabet))))
			if err != nil {
				return "", err
			}
			code[i] = alphabet[index.Int64()]
		}
		if _, found := lobbyByCode(rooms, string(code)); !found {
			return string(code), nil
		}
	}
}

func lobbyByCode(rooms map[string]Lobby, code string) (Lobby, bool) {
	for _, room := range rooms {
		if room.Code == code {
			return room, true
		}
	}
	return Lobby{}, false
}

func lobbyPassword(password, salt string) (string, error) {
	bytes, err := hex.DecodeString(salt)
	if err != nil {
		return "", err
	}
	hash, err := pbkdf2.Key(sha256.New, password, bytes, 600000, 32)
	return hex.EncodeToString(hash), err
}

func (m *Manager) lobbyDirectory(playerID string) protocol.LobbyDirectory {
	m.mu.Lock()
	defer m.mu.Unlock()
	view := protocol.LobbyDirectory{Enabled: m.LobbiesEnabled(), Lobbies: []protocol.LobbySummary{}}
	if !view.Enabled {
		return view
	}
	now := time.Now()
	for _, room := range m.state.Lobbies {
		if !room.ExpiresAt.IsZero() && !now.Before(room.ExpiresAt) {
			continue
		}
		members := make([]string, 0, len(room.Members))
		for id, leaving := range room.Members {
			if !leaving {
				members = append(members, id)
			}
		}
		summary := protocol.LobbySummary{Name: room.Name, Code: room.Code, MemberCount: len(members), PasswordRequired: room.PasswordHash != ""}
		view.Lobbies = append(view.Lobbies, summary)
		if leaving, member := room.Members[playerID]; member {
			slices.Sort(members)
			view.Membership = &protocol.LobbyMembership{LobbySummary: summary, Ready: m.lobbyReady[room.ID] && !leaving, Leaving: leaving, Members: members}
		}
	}
	slices.SortFunc(view.Lobbies, func(a, b protocol.LobbySummary) int {
		if order := strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name)); order != 0 {
			return order
		}
		return strings.Compare(a.Code, b.Code)
	})
	return view
}

type lobbyError struct {
	status  int
	message string
}

func (e lobbyError) Error() string { return e.message }

func (m *Manager) LobbyRequest(ctx context.Context, request protocol.LobbyRequest) protocol.LobbyReply {
	if !ValidID(request.PlayerID) {
		return protocol.LobbyReply{Status: http.StatusBadRequest, Error: "Invalid lobby player."}
	}
	if request.Action == "list" {
		return protocol.LobbyReply{Directory: m.lobbyDirectory(request.PlayerID)}
	}
	if !m.LobbiesEnabled() {
		return protocol.LobbyReply{Status: http.StatusServiceUnavailable, Error: "Lobbies are unavailable on this node."}
	}
	if len(request.Password) > 128 {
		return protocol.LobbyReply{Status: http.StatusBadRequest, Error: "Use a password of at most 128 bytes."}
	}
	if err := m.changeLobby(ctx, request); err != nil {
		if rejected, ok := err.(lobbyError); ok {
			return protocol.LobbyReply{Status: rejected.status, Error: rejected.message}
		}
		return protocol.LobbyReply{Status: http.StatusServiceUnavailable, Error: "Could not update the lobby. Refresh before retrying."}
	}
	return protocol.LobbyReply{Directory: m.lobbyDirectory(request.PlayerID)}
}

func (m *Manager) changeLobby(ctx context.Context, request protocol.LobbyRequest) error {
	m.lobbyMu.Lock()
	defer m.lobbyMu.Unlock()
	if err := ctx.Err(); err != nil {
		return err
	}
	now := time.Now()
	name := strings.TrimSpace(request.Name)
	code := strings.ToUpper(strings.TrimSpace(request.Code))
	player := request.PlayerID
	m.mu.Lock()
	current, member := playerLobby(m.state.Lobbies, player)
	target, found := lobbyByCode(m.state.Lobbies, code)
	m.mu.Unlock()

	var hash, salt string
	switch request.Action {
	case "create":
		if !validLobbyName(name) {
			return lobbyError{400, "Enter a lobby name between 1 and 60 characters."}
		}
		if member && !current.Members[player] && current.Name == name {
			return nil
		}
		if member {
			return lobbyError{409, "Leave your current lobby first."}
		}
		if request.Password != "" {
			random := make([]byte, 16)
			if _, err := rand.Read(random); err != nil {
				return err
			}
			salt = hex.EncodeToString(random)
			var err error
			hash, err = lobbyPassword(request.Password, salt)
			if err != nil {
				return err
			}
		}
	case "join":
		if !lobbyCodePattern.MatchString(code) {
			return lobbyError{400, "Enter a lobby code such as A1C-2BD."}
		}
		if member && !current.Members[player] && current.Code == code {
			return nil
		}
		if member {
			return lobbyError{409, "Leave your current lobby first."}
		}
		if !found || !target.ExpiresAt.IsZero() && !now.Before(target.ExpiresAt) {
			return lobbyError{404, "Lobby not found."}
		}
		if len(target.Members) >= maxLobbyMembers {
			return lobbyError{409, "This lobby is full."}
		}
		if target.PasswordHash != "" {
			if m.lobbyAttempts == nil {
				m.lobbyAttempts = map[string]time.Time{}
			}
			for id, next := range m.lobbyAttempts {
				if !now.Before(next) {
					delete(m.lobbyAttempts, id)
				}
			}
			if now.Before(m.lobbyAttempts[player]) {
				return lobbyError{429, "Wait a moment before trying another password."}
			}
			m.lobbyAttempts[player] = now.Add(3 * time.Second)
			attempt, err := lobbyPassword(request.Password, target.PasswordSalt)
			if err != nil {
				return err
			}
			if subtle.ConstantTimeCompare([]byte(attempt), []byte(target.PasswordHash)) != 1 {
				return lobbyError{403, "Incorrect lobby password."}
			}
		}
	case "leave":
		if !member || current.Members[player] {
			return nil
		}
	default:
		return lobbyError{400, "Invalid lobby action."}
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	err := m.change(func(s *State) error {
		switch request.Action {
		case "create":
			if len(s.Lobbies) >= maxLobbies {
				return lobbyError{409, "The lobby limit has been reached."}
			}
			id, err := protocol.NewID()
			if err != nil {
				return err
			}
			code, err := newLobbyCode(s.Lobbies)
			if err != nil {
				return err
			}
			if s.Lobbies == nil {
				s.Lobbies = map[string]Lobby{}
			}
			s.Version = 5
			s.Lobbies[id] = Lobby{ID: id, Name: name, Code: code, PasswordHash: hash, PasswordSalt: salt, Members: map[string]bool{player: false}}
		case "join":
			room := s.Lobbies[target.ID]
			if !room.ExpiresAt.IsZero() && !time.Now().Before(room.ExpiresAt) {
				return lobbyError{404, "Lobby not found."}
			}
			room.Members[player] = false
			room.ExpiresAt = time.Time{}
			s.Lobbies[room.ID] = room
		case "leave":
			s.Lobbies[current.ID].Members[player] = true
		}
		return nil
	})
	return err
}

func (m *Manager) lobbyLoop(ctx context.Context) {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		m.reconcileLobbies(ctx)
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (m *Manager) reconcileLobbies(ctx context.Context) {
	runtime, ok := m.runtime.(LobbyRuntime)
	if !ok {
		return
	}
	m.mu.Lock()
	rooms := clone(m.state.Lobbies)
	m.mu.Unlock()
	for id, room := range rooms {
		if m.LobbiesEnabled() && len(room.Members) > 0 {
			m.prepareLobby(ctx, runtime, id)
		}
		for player, leaving := range room.Members {
			if leaving {
				m.detachLobbyMember(ctx, runtime, id, player)
			}
		}
		if len(room.Members) == 0 && !time.Now().Before(room.ExpiresAt) {
			m.lobbyMu.Lock()
			m.mu.Lock()
			current, exists := m.state.Lobbies[id]
			m.mu.Unlock()
			if exists && len(current.Members) == 0 && !time.Now().Before(current.ExpiresAt) && runtime.RemoveLobby(ctx, id) == nil {
				_ = m.change(func(s *State) error { delete(s.Lobbies, id); delete(m.lobbyReady, id); return nil })
			}
			m.lobbyMu.Unlock()
		}
	}
}

func (m *Manager) prepareLobby(ctx context.Context, runtime LobbyRuntime, id string) {
	m.mu.Lock()
	ready := m.lobbyReady[id]
	m.mu.Unlock()
	if ready {
		return
	}
	m.lobbyMu.Lock()
	defer m.lobbyMu.Unlock()
	m.mu.Lock()
	room, exists := m.state.Lobbies[id]
	m.mu.Unlock()
	if !exists || len(room.Members) == 0 || ctx.Err() != nil {
		return
	}
	if runtime.PrepareLobby(ctx, id) == nil {
		m.mu.Lock()
		m.lobbyReady[id] = true
		m.mu.Unlock()
	}
}

func (m *Manager) detachLobbyMember(ctx context.Context, runtime LobbyRuntime, roomID, player string) {
	m.lobbyMu.Lock()
	defer m.lobbyMu.Unlock()
	m.mu.Lock()
	var workloads []Workload
	for _, w := range m.state.Workloads {
		if w.LobbyID == roomID && w.UserID == player && !w.LobbyDetached && !w.Terminal() {
			workloads = append(workloads, w)
		}
	}
	m.mu.Unlock()
	for _, w := range workloads {
		if runtime.DetachLobby(ctx, w) != nil {
			return
		}
	}
	_ = m.change(func(s *State) error {
		room, exists := s.Lobbies[roomID]
		if !exists || !room.Members[player] {
			return nil
		}
		for _, w := range workloads {
			current := s.Workloads[w.ID]
			current.LobbyDetached = true
			s.Workloads[w.ID] = current
		}
		delete(room.Members, player)
		if len(room.Members) == 0 {
			room.ExpiresAt = time.Now().Add(emptyLobbyGrace)
		}
		s.Lobbies[roomID] = room
		return nil
	})
}
