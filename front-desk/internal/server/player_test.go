package server

import (
	"context"
	"encoding/json"
	"fmt"
	"path/filepath"
	"sync"
	"testing"
	"time"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
)

func assertPlayerProjection(t *testing.T, data []byte) {
	t.Helper()
	var value any
	if err := json.Unmarshal(data, &value); err != nil {
		t.Fatal(err)
	}
	forbidden := map[string]bool{}
	for _, key := range []string{"nodeId", "authorityId", "playerId", "stateId", "bindingId", "userId", "accountId", "connectionId", "frontDeskId", "inventory", "report", "gpus", "playerStorage", "dockerStorage", "diagnostic", "imageId", "executionEnvironment", "intentId", "requestedWorkloadId", "actualWorkloadId"} {
		forbidden[key] = true
	}
	var walk func(any)
	walk = func(value any) {
		switch value := value.(type) {
		case map[string]any:
			for key, child := range value {
				if forbidden[key] {
					t.Errorf("player response exposes %s: %s", key, data)
				}
				walk(child)
			}
		case []any:
			for _, child := range value {
				walk(child)
			}
		}
	}
	walk(value)
}
func TestPlayerAPIHidesInfrastructureInAllWorkloadResponses(t *testing.T) {
	f := setup(t)
	f.account(t, "alice", "alice-private-save")
	bob := f.account(t, "bob", "bob-private-save")
	token := f.enroll(t)
	startAuthority(t, f, token, filepath.Join(t.TempDir(), "ledger.json"))
	eventually(t, f.ready)
	player := newBrowser(t, f.http.URL, "alice")
	other := newBrowser(t, f.http.URL, "bob")
	for _, client := range []*browser{player, f.admin} {
		for _, path := range []string{"/api/v1/nodes", "/api/v1/nodes/node/catalog", "/api/v1/admin/nodes/node/catalog"} {
			client.expect(t, "GET", path, "", nil, 404)
		}
		client.expect(t, "POST", "/api/v1/nodes/node/play", "obsolete", launchBody(t, player), 404)
	}
	catalog := player.expect(t, "GET", "/api/v1/catalog", "", nil, 200)
	assertPlayerProjection(t, catalog)
	var listing struct {
		Games []playerGame `json:"games"`
	}
	if err := json.Unmarshal(catalog, &listing); err != nil {
		t.Fatal(err)
	}
	if len(listing.Games) != 1 || !listing.Games[0].Available || listing.Games[0].CatalogRevision == "catalog" {
		t.Fatal("game catalog did not hide node revision behind a player selection")
	}
	for _, key := range []string{"nodeId", "authorityId", "playerId", "userId", "bindingId", "accountId"} {
		body := launchBody(t, player)
		body[key] = "some-private-identity"
		player.expect(t, "POST", "/api/v1/play", "inject-"+key, body, 400)
	}
	emptyIdentity := launchBody(t, player)
	emptyIdentity["accountId"] = ""
	player.expect(t, "POST", "/api/v1/play", "empty-identity", emptyIdentity, 400)
	body := launchBody(t, player)
	body["catalogRevision"] = "catalog"
	player.expect(t, "POST", "/api/v1/play", "raw-node-revision", body, 409)
	response := player.expect(t, "POST", "/api/v1/play", "launch", launchBody(t, player), 202)
	assertPlayerProjection(t, response)
	var workload playerWorkload
	if err := json.Unmarshal(response, &workload); err != nil {
		t.Fatal(err)
	}
	eventually(t, func() bool { return intentStatus(f, workload.ID, "accepted") })
	assertPlayerProjection(t, player.expect(t, "POST", "/api/v1/play", "launch", launchBody(t, player), 202))
	observed := player.expect(t, "GET", "/api/v1/workloads", "", nil, 200)
	assertPlayerProjection(t, observed)
	var workloads struct {
		Workloads []playerWorkload `json:"workloads"`
	}
	if err := json.Unmarshal(observed, &workloads); err != nil {
		t.Fatal(err)
	}
	if len(workloads.Workloads) != 1 || workloads.Workloads[0].ID != workload.ID || workloads.Workloads[0].State != "running" || workloads.Workloads[0].Display.FPS != 45 {
		t.Fatalf("missing game workload details: %s", observed)
	}
	assertPlayerProjection(t, other.expect(t, "GET", "/api/v1/workloads", "", nil, 200))
	other.expect(t, "POST", "/api/v1/workloads/"+workload.ID+"/stop", "steal-stop", map[string]any{}, 404)
	response = player.expect(t, "POST", "/api/v1/workloads/"+workload.ID+"/stop", "stop", map[string]any{}, 202)
	assertPlayerProjection(t, response)
	eventually(t, func() bool { return intentStatus(f, workload.ID, "stopped") })
	assertPlayerProjection(t, player.expect(t, "POST", "/api/v1/workloads/"+workload.ID+"/stop", "stop", map[string]any{}, 202))
	assertPlayerProjection(t, player.expect(t, "GET", "/api/v1/workloads", "", nil, 200))
	// Administrative routes retain infrastructure views, without catalog entries.
	nodeData := f.admin.expect(t, "GET", "/api/v1/admin/authority", "", nil, 200)
	var authority struct {
		Observation map[string]json.RawMessage `json:"observation"`
	}
	if err := json.Unmarshal(nodeData, &authority); err != nil {
		t.Fatal(err)
	}
	if _, exists := authority.Observation["catalog"]; exists {
		t.Fatal("authority details exposed catalog entries")
	}
	var status protocol.CatalogStatus
	if err := json.Unmarshal(authority.Observation["catalogStatus"], &status); err != nil {
		t.Fatal(err)
	}
	if !status.Available || status.Revision != "catalog" {
		t.Fatal("catalog readiness metadata lost")
	}

	data := f.admin.expect(t, "GET", "/api/v1/admin/workloads", "", nil, 200)
	var admin struct {
		Intents []domain.Intent `json:"intents"`
	}
	if err := json.Unmarshal(data, &admin); err != nil {
		t.Fatal(err)
	}
	if len(admin.Intents) != 1 || admin.Intents[0].UserID != "alice-private-save" {
		t.Fatal("admin workload details lost")
	}
	adminBody := map[string]any{"accountId": bob.ID, "softwareId": "openarena", "softwareVersion": "0.8.8", "catalogRevision": "catalog"}
	adminResponse := f.admin.expect(t, "POST", "/api/v1/admin/play", "admin-launch", adminBody, 202)
	var adminIntent domain.Intent
	if err := json.Unmarshal(adminResponse, &adminIntent); err != nil {
		t.Fatal(err)
	}
	if adminIntent.UserID != "bob-private-save" {
		t.Fatal("admin Play did not retain explicit infrastructure control")
	}
	eventually(t, func() bool { return intentStatus(f, adminIntent.ID, "accepted") })
	assertPlayerProjection(t, other.expect(t, "GET", "/api/v1/workloads", "", nil, 200))

}
func TestNewAccountSeesDeploymentLibraryWithoutBinding(t *testing.T) {
	f := setup(t)
	account := f.account(t, "alice")
	token := f.enroll(t)
	startAuthority(t, f, token, filepath.Join(t.TempDir(), "ledger.json"))
	eventually(t, f.ready)
	player := newBrowser(t, f.http.URL, "alice")
	data := player.expect(t, "GET", "/api/v1/catalog", "", nil, 200)
	assertPlayerProjection(t, data)
	var catalog struct {
		Games []playerGame `json:"games"`
	}
	if err := json.Unmarshal(data, &catalog); err != nil {
		t.Fatal(err)
	}
	if len(catalog.Games) != 1 || !catalog.Games[0].Available {
		t.Fatal("account did not receive the deployment library")
	}
	state, _ := f.store.Read(context.Background())
	if state.Accounts[account.ID].PlayerID == "" {
		t.Fatal("account has no stable player identity")
	}
	intent := createLaunch(t, f, player, "first")
	eventually(t, func() bool { return intentStatus(f, intent.ID, "accepted") })
	f.app.disconnectAuthority()
	player.expect(t, "POST", "/api/v1/play", "offline", launchBody(t, player), 409)
}
func TestGameSelectionFingerprintIsAccountScoped(t *testing.T) {
	f := setup(t)
	f.account(t, "alice", "alice-save")
	f.account(t, "bob", "bob-save")
	token := f.enroll(t)
	startAuthority(t, f, token, filepath.Join(t.TempDir(), "ledger.json"))
	eventually(t, f.ready)
	player := newBrowser(t, f.http.URL, "alice")
	other := newBrowser(t, f.http.URL, "bob")
	body := launchBody(t, player)
	other.expect(t, "POST", "/api/v1/play", "wrong-account-selection", body, 409)
	// A metadata edit without a version change also changes the public selection.
	err := f.store.Transact(context.Background(), func(s *domain.State) error {
		observation := s.Observation
		entry := observation.Catalog["openarena"]
		entry.LaunchDefaults.FPS = 120
		observation.Catalog["openarena"] = entry
		observation.CatalogStatus.Revision = "edited-catalog"
		s.Observation = observation
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	player.expect(t, "POST", "/api/v1/play", "stale-selection", body, 409)
}
func TestLocalWorkloadProjectionAndStopRetainPublicIdentity(t *testing.T) {
	f := setup(t)
	f.account(t, "alice", "save")
	token := f.enroll(t)
	node := startAuthority(t, f, token, filepath.Join(t.TempDir(), "ledger.json"))
	eventually(t, f.ready)
	player := newBrowser(t, f.http.URL, "alice")
	now := time.Now().UTC()
	user := protocol.User{UserID: "save", DisplayName: "save", CreatedAt: now, UpdatedAt: now}
	workload := protocol.Workload{WorkloadID: "local-game", UserID: "save", SoftwareID: "openarena", SoftwareVersion: "0.8.8", State: "running", Display: protocol.Display{Width: 1280, Height: 720, FPS: 60}, Diagnostic: "/private/player-volume", ImageID: "private-image-id", CreatedAt: now, UpdatedAt: now}
	node.mu.Lock()
	node.state.Users[user.UserID] = user
	node.state.Workloads[workload.WorkloadID] = workload
	node.sequence++
	update := protocol.Update{Header: node.header("update"), Sequence: node.sequence, ObservedAt: now, Users: []protocol.User{user}, Workloads: []protocol.Workload{workload}}
	if err := node.save(); err != nil {
		t.Fatal(err)
	}
	node.mu.Unlock()
	if err := node.write(&update); err != nil {
		t.Fatal(err)
	}
	eventually(t, func() bool {
		state, _ := f.store.Read(context.Background())
		_, exists := state.Observation.Workloads["local-game"]
		return exists
	})
	data := player.expect(t, "GET", "/api/v1/workloads", "", nil, 200)
	assertPlayerProjection(t, data)
	response := player.expect(t, "POST", "/api/v1/workloads/local-game/stop", "stop-local", map[string]any{}, 202)
	assertPlayerProjection(t, response)
	var stopped playerWorkload
	if err := json.Unmarshal(response, &stopped); err != nil {
		t.Fatal(err)
	}
	if stopped.ID != "local-game" {
		t.Fatal("imported local workload changed public identity")
	}
	eventually(t, func() bool {
		state, _ := f.store.Read(context.Background())
		return state.Observation.Workloads["local-game"].State == "stopped"
	})
	data = player.expect(t, "GET", "/api/v1/workloads", "", nil, 200)
	assertPlayerProjection(t, data)
	var listing struct {
		Workloads []playerWorkload `json:"workloads"`
	}
	if err := json.Unmarshal(data, &listing); err != nil {
		t.Fatal(err)
	}
	if len(listing.Workloads) != 1 || listing.Workloads[0].ID != "local-game" || listing.Workloads[0].State != "stopped" {
		t.Fatalf("local stop lost public identity: %s", data)
	}
}

// Exercise admission with a synchronized observation and no dispatch loop so
// pending and stopping states stay fixed while the HTTP transaction runs.
func TestPlayerOneActiveGame(t *testing.T) {
	cases := []struct {
		workloadVersion                         string
		name, intentStatus, workloadState       string
		sameGame, admin, otherUser, extraActive bool
		want                                    int
	}{
		{name: "pending", intentStatus: "pending", want: 409},
		{name: "accepted", intentStatus: "accepted", want: 409},
		{name: "pending stop", intentStatus: "pendingStop", want: 409},
		{name: "recovery fault", intentStatus: "recoveryFault", want: 409},
		{name: "same pending stop", intentStatus: "pendingStop", sameGame: true, want: 409},
		{name: "same recovery fault", intentStatus: "recoveryFault", sameGame: true, want: 409},
		{name: "reuse pending", intentStatus: "pending", sameGame: true, want: 202},
		{name: "reuse accepted", intentStatus: "accepted", sameGame: true, want: 202},
		{name: "reuse cannot hide another intent", intentStatus: "accepted", sameGame: true, extraActive: true, want: 409},
		{name: "reuse cannot hide local workload", intentStatus: "accepted", sameGame: true, workloadState: "running", extraActive: true, want: 409},
		{name: "observed preparing", workloadState: "preparing", want: 409},
		{name: "adopt observed preparing", workloadState: "preparing", sameGame: true, want: 202},
		{name: "cancelled intent", intentStatus: "cancelled", want: 202},
		{name: "rejected intent", intentStatus: "rejected", want: 202},
		{name: "observed starting", workloadState: "starting", want: 409},
		{name: "observed running", workloadState: "running", want: 409},
		{name: "reuse older version", workloadState: "running", workloadVersion: "older-version", sameGame: true, want: 202},
		{name: "another game older version", workloadState: "running", workloadVersion: "older-version", want: 409},
		{name: "observed stopping", workloadState: "stopping", want: 409},
		{name: "same observed stopping", workloadState: "stopping", sameGame: true, want: 409},
		{name: "adopt observed starting", workloadState: "starting", sameGame: true, want: 202},
		{name: "adopt observed running", workloadState: "running", sameGame: true, want: 202},
		{name: "observed stopped", workloadState: "stopped", want: 202},
		{name: "observed failed", workloadState: "failed", want: 202},
		{name: "intent and workload stopped", intentStatus: "stopped", workloadState: "stopped", want: 202},
		{name: "intent and workload failed", intentStatus: "failed", workloadState: "failed", want: 202},
		{name: "other player intent", intentStatus: "accepted", otherUser: true, want: 202},
		{name: "other player workload", workloadState: "running", otherUser: true, want: 202},
		{name: "admin pending", intentStatus: "pending", admin: true, want: 202},
		{name: "admin accepted", intentStatus: "accepted", admin: true, want: 202},
		{name: "admin pending stop", intentStatus: "pendingStop", admin: true, want: 202},
		{name: "admin recovery fault", intentStatus: "recoveryFault", admin: true, want: 202},
		{name: "admin observed running", workloadState: "running", admin: true, want: 202},
		{name: "admin observed stopping", workloadState: "stopping", admin: true, want: 202},
		{name: "admin retains stopping reuse", intentStatus: "pendingStop", sameGame: true, admin: true, want: 202},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := setup(t)
			account := f.account(t, "alice", "alice-save")
			f.enroll(t)
			now := time.Now().UTC()
			softwareID := "another-game"
			if tc.sameGame {
				softwareID = "openarena"
			}
			userID := "alice-save"
			if tc.otherUser {
				userID = "someone-else"
			}
			err := f.store.Transact(context.Background(), func(s *domain.State) error {
				s.Observation.ConnectionID = "test-connection"
				s.Observation.Inventory = protocol.Check{Ready: true}
				s.Observation.InventoryReceived = now
				s.Observation.CatalogStatus = protocol.CatalogStatus{Available: true, Revision: "catalog", ObservedAt: &now}
				s.Observation.Catalog = map[string]protocol.CatalogEntry{"openarena": {SoftwareID: "openarena", SoftwareVersion: "0.8.8", SoftwareName: "OpenArena"}}
				s.Observation.Workloads = map[string]protocol.Workload{}
				if tc.intentStatus != "" {
					desired := "running"
					if tc.intentStatus == "pendingStop" {
						desired = "stopped"
					}
					s.Intents["existing"] = domain.Intent{ID: "existing", RequestedWorkloadID: "existing", AccountID: account.ID, UserID: userID, SoftwareID: softwareID, Desired: desired, Status: tc.intentStatus, Created: now}
				}
				if tc.workloadState != "" {
					observedSoftware := softwareID
					if tc.extraActive {
						observedSoftware = "another-game"
					}
					version := tc.workloadVersion
					if version == "" {
						version = "0.8.8"
					}
					s.Observation.Workloads["local"] = protocol.Workload{WorkloadID: "local", UserID: userID, SoftwareID: observedSoftware, SoftwareVersion: version, State: tc.workloadState, CreatedAt: now}
				} else if tc.extraActive {
					s.Intents["other"] = domain.Intent{ID: "other", AccountID: account.ID, UserID: userID, SoftwareID: "another-game", Desired: "running", Status: "accepted", Created: now}
				}
				return nil
			})
			if err != nil {
				t.Fatal(err)
			}
			f.app.mu.Lock()
			f.app.link = &authorityLink{id: "test-connection", synced: true}
			f.app.mu.Unlock()
			t.Cleanup(func() {
				f.app.mu.Lock()
				f.app.link = nil
				f.app.mu.Unlock()
			})
			player := newBrowser(t, f.http.URL, "alice")
			client, route := player, "/api/v1/play"
			body := launchBody(t, player)
			if tc.admin {
				client, route = f.admin, "/api/v1/admin/play"
				body["accountId"] = account.ID
				body["catalogRevision"] = "catalog"
			}
			before, err := f.store.Read(context.Background())
			if err != nil {
				t.Fatal(err)
			}
			response := client.expect(t, "POST", route, "launch", body, tc.want)
			after, err := f.store.Read(context.Background())
			if err != nil {
				t.Fatal(err)
			}
			if tc.want == 409 {
				var failure struct {
					Error string `json:"error"`
				}
				if err := json.Unmarshal(response, &failure); err != nil {
					t.Fatal(err)
				}
				wantError := "stop your current game before starting another"
				if tc.intentStatus == "pendingStop" || tc.workloadState == "stopping" {
					wantError = "wait for your current game to finish stopping before starting another"
				}
				if failure.Error != wantError {
					t.Fatalf("got conflict %q, want %q", failure.Error, wantError)
				}
				if len(after.Intents) != len(before.Intents) || len(after.Commands) != len(before.Commands) || len(after.Requests) != len(before.Requests) {
					t.Fatal("rejected launch changed durable launch state")
				}
				return
			}
			var result struct {
				ID       string `json:"workloadId"`
				IntentID string `json:"intentId"`
			}
			if err := json.Unmarshal(response, &result); err != nil {
				t.Fatal(err)
			}
			if tc.admin {
				result.ID = result.IntentID
			}
			reuse := tc.sameGame && tc.intentStatus != "" && activeIntent(before.Intents["existing"])
			if reuse {
				if result.ID != "existing" || len(after.Commands) != len(before.Commands) {
					t.Fatal("same-game launch did not reuse existing intent")
				}
			} else if result.ID == "" || len(after.Intents) != len(before.Intents)+1 || len(after.Commands) != len(before.Commands)+1 {
				t.Fatal("allowed launch did not create an intent and command")
			}
			client.expect(t, "POST", route, "launch", body, 202)
			client.expect(t, "POST", route, "fresh-key", body, 202)
			final, err := f.store.Read(context.Background())
			if err != nil {
				t.Fatal(err)
			}
			if len(final.Intents) != len(after.Intents) || len(final.Commands) != len(after.Commands) {
				t.Fatal("repeat launch created additional intent or command")
			}
		})
	}
}

// Release requests together against the HTTP API, with no dispatcher to consume
// pending intents, so admission must serialize competing launch transactions.
func TestPlayerConcurrentLaunches(t *testing.T) {
	for _, sameGame := range []bool{false, true} {
		t.Run(fmt.Sprintf("sameGame=%t", sameGame), func(t *testing.T) {
			f := setup(t)
			f.account(t, "alice", "alice-save")
			f.enroll(t)
			now := time.Now().UTC()
			err := f.store.Transact(context.Background(), func(s *domain.State) error {
				s.Observation.ConnectionID = "test-connection"
				s.Observation.Inventory = protocol.Check{Ready: true}
				s.Observation.InventoryReceived = now
				s.Observation.CatalogStatus = protocol.CatalogStatus{Available: true, Revision: "catalog", ObservedAt: &now}
				s.Observation.Catalog = map[string]protocol.CatalogEntry{}
				for _, id := range []string{"openarena", "second-game"} {
					s.Observation.Catalog[id] = protocol.CatalogEntry{SoftwareID: id, SoftwareVersion: "0.8.8", SoftwareName: id}
				}
				return nil
			})
			if err != nil {
				t.Fatal(err)
			}
			f.app.mu.Lock()
			f.app.link = &authorityLink{id: "test-connection", synced: true}
			f.app.mu.Unlock()
			t.Cleanup(func() { f.app.mu.Lock(); f.app.link = nil; f.app.mu.Unlock() })
			player := newBrowser(t, f.http.URL, "alice")
			bodies := []map[string]any{launchBody(t, player), launchBody(t, player)}
			if !sameGame {
				state, err := f.store.Read(context.Background())
				if err != nil {
					t.Fatal(err)
				}
				bodies[1]["softwareId"] = "second-game"
				for _, account := range state.Accounts {
					if account.PlayerID == "alice-save" {
						bodies[1]["catalogRevision"] = gameRevision(state, account, state.Observation.Catalog["second-game"])
					}
				}
			}
			start := make(chan struct{})
			codes := make([]int, 2)
			var workers sync.WaitGroup
			for i := range bodies {
				workers.Add(1)
				go func(i int) {
					defer workers.Done()
					<-start
					codes[i], _ = player.request(t, "POST", "/api/v1/play", fmt.Sprintf("launch-%d", i), bodies[i])
				}(i)
			}
			close(start)
			workers.Wait()
			accepted, conflicts := 0, 0
			for _, code := range codes {
				switch code {
				case 202:
					accepted++
				case 409:
					conflicts++
				default:
					t.Fatalf("unexpected response %d", code)
				}
			}
			if sameGame && accepted != 2 || !sameGame && (accepted != 1 || conflicts != 1) {
				t.Fatalf("unexpected responses %v", codes)
			}
			state, err := f.store.Read(context.Background())
			if err != nil {
				t.Fatal(err)
			}
			if len(state.Intents) != 1 || len(state.Commands) != 1 {
				t.Fatalf("competing launches created %d intents and %d commands", len(state.Intents), len(state.Commands))
			}
		})
	}
}
