package server

import (
	"encoding/json"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
	"reflect"
	"time"
)

type assembly struct {
	begin       protocol.SnapshotBegin
	observation domain.Observation
	bytes       int
	collection  int
	started     time.Time
}

func beginSnapshot(message *protocol.SnapshotBegin, size int) *assembly {
	return &assembly{begin: *message, bytes: size, started: time.Now(), observation: domain.Observation{ConnectionID: message.ConnectionID, Sequence: message.Sequence, ObservedAt: message.ObservedAt, InventoryReceived: time.Now().UTC(), Inventory: message.Inventory, Report: message.Report, CatalogStatus: message.CatalogStatus, Users: map[string]protocol.User{}, Workloads: map[string]protocol.Workload{}, Catalog: map[string]protocol.CatalogEntry{}}}
}
func (s *assembly) page(message *protocol.SnapshotPage, size int) error {
	if message.SnapshotID != s.begin.SnapshotID || message.Sequence != s.begin.Sequence || message.ConnectionID != s.begin.ConnectionID {
		return badMessage("snapshot identity mismatch")
	}
	s.bytes += size
	if s.bytes > protocol.MaxSnapshotBytes {
		return tooLarge("snapshot exceeds total limit")
	}
	collections := []string{"users", "workloads", "catalog"}
	counts := []int{s.begin.Counts.Users, s.begin.Counts.Workloads, s.begin.Counts.Catalog}
	lengths := []int{len(s.observation.Users), len(s.observation.Workloads), len(s.observation.Catalog)}
	index := -1
	for i, name := range collections {
		if name == message.Collection {
			index = i
		}
	}
	if index < s.collection || index < 0 || message.Offset != lengths[index] || len(message.Items) == 0 || lengths[index]+len(message.Items) > counts[index] {
		return badMessage("invalid snapshot page order or count")
	}
	for i := s.collection; i < index; i++ {
		if lengths[i] != counts[i] {
			return badMessage("snapshot skipped an incomplete collection")
		}
	}
	s.collection = index
	for _, item := range message.Items {
		switch index {
		case 0:
			var user protocol.User
			if err := json.Unmarshal(item, &user); err != nil {
				return err
			}
			if _, exists := s.observation.Users[user.UserID]; exists {
				return badMessage("duplicate user")
			}
			s.observation.Users[user.UserID] = user
		case 1:
			var workload protocol.Workload
			if err := json.Unmarshal(item, &workload); err != nil {
				return err
			}
			if _, exists := s.observation.Workloads[workload.WorkloadID]; exists {
				return badMessage("duplicate workload")
			}
			s.observation.Workloads[workload.WorkloadID] = workload
		case 2:
			var entry protocol.CatalogEntry
			if err := json.Unmarshal(item, &entry); err != nil {
				return err
			}
			if _, exists := s.observation.Catalog[entry.SoftwareID]; exists {
				return badMessage("duplicate catalog software")
			}
			s.observation.Catalog[entry.SoftwareID] = entry
		}
	}
	return nil
}
func (s *assembly) end(message *protocol.SnapshotEnd, size int) error {
	if s.bytes+size > protocol.MaxSnapshotBytes || message.SnapshotID != s.begin.SnapshotID || message.Sequence != s.begin.Sequence || message.ConnectionID != s.begin.ConnectionID || len(s.observation.Users) != s.begin.Counts.Users || len(s.observation.Workloads) != s.begin.Counts.Workloads || len(s.observation.Catalog) != s.begin.Counts.Catalog {
		return badMessage("incomplete snapshot")
	}
	if s.observation.CatalogStatus.Revision == "" && len(s.observation.Catalog) != 0 {
		return badMessage("catalog entries have no revision")
	}
	for _, workload := range s.observation.Workloads {
		if _, exists := s.observation.Users[workload.UserID]; !exists {
			return badMessage("workload has no user")
		}
	}
	return nil
}
func compatibleWorkload(before, after protocol.Workload) bool {
	if before.WorkloadID != after.WorkloadID || before.UserID != after.UserID || before.SoftwareID != after.SoftwareID || before.SoftwareVersion != after.SoftwareVersion || before.Display != after.Display || !before.CreatedAt.Equal(after.CreatedAt) {
		return false
	}
	if domain.Terminal(before.State) && before.State != after.State {
		return false
	}
	allowed := map[string]map[string]bool{"preparing": {"preparing": true, "starting": true, "running": true, "stopping": true, "stopped": true, "failed": true}, "starting": {"starting": true, "running": true, "stopping": true, "stopped": true, "failed": true}, "running": {"running": true, "stopping": true, "stopped": true, "failed": true}, "stopping": {"stopping": true, "stopped": true, "failed": true}, "stopped": {"stopped": true}, "failed": {"failed": true}}
	return allowed[before.State][after.State]
}
func validateObservation(before, next domain.Observation, full bool) error {
	for id, old := range before.Workloads {
		current, exists := next.Workloads[id]
		if !exists && full {
			return badMessage("previous workload missing from retained history")
		}
		if exists && !compatibleWorkload(old, current) {
			return badMessage("workload history contradicts prior observation")
		}
	}
	for id, old := range before.Users {
		current, exists := next.Users[id]
		if full && !exists {
			return badMessage("previous user missing from retained history")
		}
		if exists && !old.CreatedAt.Equal(current.CreatedAt) {
			return badMessage("player identity history changed")
		}
	}
	if full && before.CatalogStatus.Revision != "" && before.CatalogStatus.Revision == next.CatalogStatus.Revision && !reflect.DeepEqual(before.Catalog, next.Catalog) {
		return badMessage("catalog changed without a new revision")
	}
	return nil
}
func updateObservation(observation *domain.Observation, message *protocol.Update) error {
	seen := map[string]bool{}
	for _, user := range message.Users {
		if seen[user.UserID] {
			return badMessage("duplicate user upsert")
		}
		seen[user.UserID] = true
		observation.Users[user.UserID] = user
	}
	seen = map[string]bool{}
	for _, workload := range message.Workloads {
		if seen[workload.WorkloadID] {
			return badMessage("duplicate workload upsert")
		}
		seen[workload.WorkloadID] = true
		if _, exists := observation.Users[workload.UserID]; !exists {
			return badMessage("workload has no user")
		}
		observation.Workloads[workload.WorkloadID] = workload
	}
	if message.Inventory != nil {
		observation.Inventory = *message.Inventory
		observation.InventoryReceived = time.Now().UTC()
	}
	if message.Report != nil {
		observation.Report = message.Report
	}
	if message.CatalogStatus != nil {
		if message.CatalogStatus.Revision != observation.CatalogStatus.Revision {
			return badMessage("catalog revision requires a full snapshot")
		}
		observation.CatalogStatus = *message.CatalogStatus
	}
	observation.Sequence = message.Sequence
	observation.ObservedAt = message.ObservedAt
	return nil
}
