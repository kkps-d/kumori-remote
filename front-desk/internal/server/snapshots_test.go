package server

import (
	"encoding/json"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"testing"
	"time"
)

func snapshotBegin() protocol.SnapshotBegin {
	return protocol.SnapshotBegin{SnapshotIdentity: protocol.SnapshotIdentity{Header: protocol.Header{Type: "snapshot.begin", ConnectionID: "connection"}, SnapshotID: "snapshot", Sequence: 1}, ObservedAt: time.Now().UTC(), Counts: protocol.Counts{Users: 1}}
}
func TestSnapshotCountsOrderDuplicatesAndBounds(t *testing.T) {
	now := time.Now().UTC()
	user, _ := json.Marshal(protocol.User{UserID: "alice", DisplayName: "Alice", CreatedAt: now, UpdatedAt: now})
	for _, scenario := range []string{"incomplete", "wrong-offset", "duplicate", "order", "total-size", "identity"} {
		t.Run(scenario, func(t *testing.T) {
			begin := snapshotBegin()
			s := beginSnapshot(&begin, 100)
			identity := begin.SnapshotIdentity
			identity.Type = "snapshot.page"
			page := protocol.SnapshotPage{SnapshotIdentity: identity, Collection: "users", Items: []json.RawMessage{user}}
			switch scenario {
			case "incomplete":
				identity.Type = "snapshot.end"
				if err := s.end(&protocol.SnapshotEnd{SnapshotIdentity: identity}, 10); err == nil {
					t.Fatal("incomplete snapshot accepted")
				}
				return
			case "wrong-offset":
				page.Offset = 1
			case "duplicate":
				s.begin.Counts.Users = 2
				page.Items = append(page.Items, user)
			case "order":
				page.Collection = "catalog"
			case "total-size":
				s.bytes = protocol.MaxSnapshotBytes
			case "identity":
				page.SnapshotID = "other"
			}
			if err := s.page(&page, 100); err == nil {
				t.Fatal("invalid snapshot accepted")
			}
		})
	}
}

func TestPreparingTransitionsAndSkippedSnapshots(t *testing.T) {
	before := protocol.Workload{WorkloadID: "work", UserID: "player", SoftwareID: "game", SoftwareVersion: "one", State: "preparing"}
	for _, state := range []string{"preparing", "starting", "running", "stopping", "stopped", "failed"} {
		after := before
		after.State = state
		if !compatibleWorkload(before, after) {
			t.Fatalf("rejected preparation transition to %s", state)
		}
	}
	after := before
	before.State = "running"
	if compatibleWorkload(before, after) {
		t.Fatal("running workload returned to preparing")
	}
}
