package server

import (
	"net/http"
	"net/url"
	"sort"
	"time"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
)

// Player projections deliberately omit infrastructure identity and raw errors.
// Keep them separate from the operator and node-management wire models.
type playerGame struct {
	CoverURL        string           `json:"coverUrl,omitempty"`
	SoftwareID      string           `json:"softwareId"`
	SoftwareVersion string           `json:"softwareVersion"`
	SoftwareName    string           `json:"softwareName"`
	Description     string           `json:"description"`
	LaunchDefaults  protocol.Display `json:"launchDefaults"`
	CatalogRevision string           `json:"catalogRevision"`
	Available       bool             `json:"available"`
}
type playerWorkload struct {
	StreamReady             bool              `json:"streamReady"`
	StreamUnavailableReason string            `json:"streamUnavailableReason,omitempty"`
	LocalViewerURL          string            `json:"localViewerUrl,omitempty"`
	ID                      string            `json:"workloadId"`
	SoftwareID              string            `json:"softwareId"`
	SoftwareVersion         string            `json:"softwareVersion,omitempty"`
	Desired                 string            `json:"desired"`
	Status                  string            `json:"status"`
	State                   string            `json:"state,omitempty"`
	Display                 *protocol.Display `json:"display,omitempty"`
	Created                 time.Time         `json:"createdAt"`
	Updated                 *time.Time        `json:"updatedAt,omitempty"`
	Stale                   bool              `json:"stale"`
}

func activeIntent(intent domain.Intent) bool {
	return intent.Status == "pending" || intent.Status == "accepted" || intent.Status == "pendingStop" || intent.Status == "recoveryFault"
}
func gameRevision(state domain.State, account domain.StoredAccount, entry protocol.CatalogEntry) string {
	authorityID := ""
	stateID := ""
	if state.Authority != nil {
		authorityID = state.Authority.ID
		stateID = state.Authority.StateID
	}
	return domain.Digest(semantic("game", struct {
		ServiceID, AuthorityID, StateID, AccountID, PlayerID, Revision string
		Entry                                                          protocol.CatalogEntry
	}{state.ServiceID, authorityID, stateID, account.ID, account.PlayerID, state.Observation.CatalogStatus.Revision, entry}))
}
func (a *App) gameAvailable(state domain.State, playerID string) bool {
	profile := state.Observation.Users[playerID]
	return state.Authority != nil && state.Authority.Enabled && !profile.Archived && a.ready(state.Observation)
}
func (a *App) games(w http.ResponseWriter, r *http.Request) {
	state, err := a.repo.Read(r.Context())
	if err != nil {
		failure(w, err)
		return
	}
	account := state.Accounts[actor(r).Account.ID]
	games := []playerGame{}
	a.mu.Lock()
	available := a.gameAvailable(state, account.PlayerID)
	for _, entry := range state.Observation.Catalog {
		games = append(games, playerGame{CoverURL: coverURL(entry.CoverID), SoftwareID: entry.SoftwareID, SoftwareVersion: entry.SoftwareVersion, SoftwareName: entry.SoftwareName, Description: entry.Description, LaunchDefaults: entry.LaunchDefaults, CatalogRevision: gameRevision(state, account, entry), Available: available})
	}
	a.mu.Unlock()
	sort.Slice(games, func(i, j int) bool { return games[i].SoftwareID < games[j].SoftwareID })
	respond(w, 200, map[string]any{"games": games})
}
func (a *App) projectIntent(state domain.State, intent domain.Intent) playerWorkload {
	value := playerWorkload{ID: intent.ID, SoftwareID: intent.SoftwareID, Desired: intent.Desired, Status: intent.Status, Created: intent.Created, Stale: state.Authority == nil || !state.Authority.Enabled || !a.ready(state.Observation)}
	hasPlay := false
	for _, command := range state.Commands {
		if command.IntentID == intent.ID && command.Operation == protocol.Play {
			hasPlay = true
			value.SoftwareVersion = command.Command.SoftwareVersion
			break
		}
	}
	if !hasPlay && intent.ActualWorkloadID != "" {
		value.ID = intent.ActualWorkloadID
	}
	observation := state.Observation
	actual := intent.ActualWorkloadID
	if actual == "" {
		actual = intent.RequestedWorkloadID
	}
	if workload, exists := observation.Workloads[actual]; exists && workload.UserID == intent.UserID && workload.SoftwareID == intent.SoftwareID {
		if !hasPlay {
			value.Created = workload.CreatedAt
		}
		value.SoftwareVersion = workload.SoftwareVersion
		value.State = workload.State
		value.LocalViewerURL = a.localViewerURL(workload, value.Stale, intent.Desired)
		display := workload.Display
		value.Display = &display
		updated := workload.UpdatedAt
		value.Updated = &updated
	}
	value.StreamUnavailableReason = a.streamReady(state, actual)
	value.StreamReady = value.StreamUnavailableReason == ""
	return value
}
func (a *App) respondIntent(w http.ResponseWriter, r *http.Request, intent domain.Intent) {
	if isAdminRoute(r) {
		respond(w, 202, intent)
		return
	}
	state, err := a.repo.Read(r.Context())
	if err != nil {
		failure(w, err)
		return
	}
	a.mu.Lock()
	projection := a.projectIntent(state, intent)
	a.mu.Unlock()
	respond(w, 202, projection)
}
func (a *App) playerWorkloads(w http.ResponseWriter, r *http.Request) {
	state, err := a.repo.Read(r.Context())
	if err != nil {
		failure(w, err)
		return
	}
	accountID := actor(r).Account.ID
	values := []playerWorkload{}
	// Prefer a live intent when several historical requests alias one workload.
	intents := []domain.Intent{}
	for _, intent := range state.Intents {
		if intent.AccountID == accountID {
			intents = append(intents, intent)
		}
	}
	sort.Slice(intents, func(i, j int) bool {
		if intents[i].Created.Equal(intents[j].Created) {
			return intents[i].ID < intents[j].ID
		}
		return intents[i].Created.After(intents[j].Created)
	})
	covered := map[string]bool{}
	a.mu.Lock()
	for _, intent := range intents {
		actual := intent.ActualWorkloadID
		if actual == "" {
			actual = intent.RequestedWorkloadID
		}
		key := actual
		if covered[key] {
			continue
		}
		covered[key] = true
		values = append(values, a.projectIntent(state, intent))
	}
	playerID := state.Accounts[accountID].PlayerID
	observation := state.Observation
	for id, workload := range observation.Workloads {
		if workload.UserID != playerID || covered[id] {
			continue
		}
		display := workload.Display
		updated := workload.UpdatedAt
		values = append(values, playerWorkload{LocalViewerURL: a.localViewerURL(workload, state.Authority == nil || !state.Authority.Enabled || !a.ready(observation), "running"), ID: id, SoftwareID: workload.SoftwareID, SoftwareVersion: workload.SoftwareVersion, Desired: "running", Status: workload.State, State: workload.State, Display: &display, Created: workload.CreatedAt, Updated: &updated, Stale: state.Authority == nil || !state.Authority.Enabled || !a.ready(observation)})
	}

	for index := range values {
		actual := resolveWorkload(state, values[index].ID)
		values[index].StreamUnavailableReason = a.streamReady(state, actual)
		values[index].StreamReady = values[index].StreamUnavailableReason == ""
	}
	a.mu.Unlock()
	sort.Slice(values, func(i, j int) bool {
		if values[i].Created.Equal(values[j].Created) {
			return values[i].ID < values[j].ID
		}
		return values[i].Created.Before(values[j].Created)
	})
	respond(w, 200, map[string]any{"workloads": values})
}

func (a *App) localViewerURL(w protocol.Workload, stale bool, desired string) string {
	if a.config.LocalViewerOrigin == "" || stale || desired != "running" || w.State != "running" || !protocol.ValidLocalAgentURL(w.LocalAgentURL) {
		return ""
	}
	endpoint, _ := url.Parse(w.LocalAgentURL)
	return a.config.LocalViewerOrigin + "/?localAgent=" + url.QueryEscape(endpoint.Host)
}
