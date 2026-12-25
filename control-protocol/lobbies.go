package protocol

const LobbyEndpoint = "/api/v1/authority/lobbies"

type LobbyRequest struct {
	Action   string `json:"action"`
	PlayerID string `json:"playerId"`
	Name     string `json:"name,omitempty"`
	Code     string `json:"code,omitempty"`
	Password string `json:"password,omitempty"`
}

type LobbySummary struct {
	Name             string `json:"name"`
	Code             string `json:"code"`
	MemberCount      int    `json:"memberCount"`
	PasswordRequired bool   `json:"passwordRequired"`
}

type LobbyMembership struct {
	LobbySummary
	Ready   bool     `json:"ready"`
	Leaving bool     `json:"leaving"`
	Members []string `json:"members"`
}

type LobbyDirectory struct {
	Enabled    bool             `json:"enabled"`
	Lobbies    []LobbySummary   `json:"lobbies"`
	Membership *LobbyMembership `json:"membership"`
}

type LobbyReply struct {
	Directory LobbyDirectory `json:"directory"`
	Status    int            `json:"status,omitempty"`
	Error     string         `json:"error,omitempty"`
}
