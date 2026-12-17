package upstream

import (
	"encoding/json"
	"fmt"
	"reflect"
	"sort"
	"time"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
)

type batch struct {
	frames [][]byte
	kind   string
}

func encode(message any) ([]byte, error) { return protocol.Encode(message) }

func snapshot(o agent.Observation, connectionID string, sequence uint64) (batch, string, error) {
	id, err := protocol.NewID()
	if err != nil {
		return batch{}, "", err
	}
	identity := protocol.SnapshotIdentity{Header: protocol.Header{Type: "snapshot.begin", ConnectionID: connectionID}, SnapshotID: id, Sequence: sequence}
	begin := protocol.SnapshotBegin{SnapshotIdentity: identity, ObservedAt: o.ObservedAt, Inventory: o.Inventory, Report: o.Report, CatalogStatus: o.CatalogStatus, Counts: protocol.Counts{Users: len(o.Users), Workloads: len(o.Workloads), Catalog: len(o.Catalog)}}
	data, err := encode(&begin)
	if err != nil {
		return batch{}, "", err
	}
	result := batch{kind: "snapshot", frames: [][]byte{data}}
	total := len(data)
	collections := []struct {
		name  string
		items []json.RawMessage
	}{{name: "users"}, {name: "workloads"}, {name: "catalog"}}
	sort.Slice(o.Users, func(i, j int) bool { return o.Users[i].UserID < o.Users[j].UserID })
	sort.Slice(o.Workloads, func(i, j int) bool { return o.Workloads[i].WorkloadID < o.Workloads[j].WorkloadID })
	sort.Slice(o.Catalog, func(i, j int) bool { return o.Catalog[i].SoftwareID < o.Catalog[j].SoftwareID })
	// Raw item bytes are a lower bound on transfer size. Reject overflow before
	// allocating/validating pages for history that cannot possibly fit.
	rawTotal := total
	addItem := func(collection int, item any) error {
		data, err := json.Marshal(item)
		if err != nil {
			return err
		}
		rawTotal += len(data)
		if rawTotal > protocol.MaxSnapshotBytes {
			return fmt.Errorf("retained history exceeds snapshot limits")
		}
		collections[collection].items = append(collections[collection].items, data)
		return nil
	}
	for _, item := range o.Users {
		if err := addItem(0, item); err != nil {
			return batch{}, "", err
		}
	}
	for _, item := range o.Workloads {
		if err := addItem(1, item); err != nil {
			return batch{}, "", err
		}
	}
	for _, item := range o.Catalog {
		if err := addItem(2, item); err != nil {
			return batch{}, "", err
		}
	}
	for _, c := range collections {
		for offset := 0; offset < len(c.items); {
			pageIdentity := identity
			pageIdentity.Type = "snapshot.page"
			page := protocol.SnapshotPage{SnapshotIdentity: pageIdentity, Collection: c.name, Offset: offset, Items: []json.RawMessage{}}
			empty, err := json.Marshal(&page)
			if err != nil {
				return batch{}, "", err
			}
			pageBytes := len(empty)
			for offset+len(page.Items) < len(c.items) && len(page.Items) < protocol.MaxPageItems {
				item := c.items[offset+len(page.Items)]
				added := len(item)
				if len(page.Items) > 0 {
					added++
				}
				if pageBytes+added > protocol.MaxPageBytes {
					break
				}
				page.Items = append(page.Items, item)
				pageBytes += added
			}
			if len(page.Items) == 0 {
				return batch{}, "", fmt.Errorf("a retained record exceeds snapshot page limits")
			}
			accepted, err := encode(&page)
			if err != nil {
				return batch{}, "", err
			}
			total += len(accepted)
			if total > protocol.MaxSnapshotBytes {
				return batch{}, "", fmt.Errorf("retained history exceeds snapshot limits")
			}
			result.frames = append(result.frames, accepted)
			offset += len(page.Items)
		}
	}
	identity.Type = "snapshot.end"
	data, err = encode(&protocol.SnapshotEnd{SnapshotIdentity: identity})
	if err != nil {
		return batch{}, "", err
	}
	if total+len(data) > protocol.MaxSnapshotBytes {
		return batch{}, "", fmt.Errorf("retained history exceeds snapshot limits")
	}
	result.frames = append(result.frames, data)
	return result, id, nil
}

// Only the latest complete upsert is needed. Users precede workloads that may
// reference them, including when a large delta must span several frames.
func updates(before, after agent.Observation, connectionID string, sequence uint64, force bool) (batch, uint64, error) {
	users := map[string]protocol.User{}
	for _, u := range before.Users {
		users[u.UserID] = u
	}
	workloads := map[string]protocol.Workload{}
	for _, w := range before.Workloads {
		workloads[w.WorkloadID] = w
	}
	var changedUsers []protocol.User
	var changedWorkloads []protocol.Workload
	for _, u := range after.Users {
		if old, ok := users[u.UserID]; !ok || !reflect.DeepEqual(old, u) {
			changedUsers = append(changedUsers, u)
		}
	}
	for _, w := range after.Workloads {
		if old, ok := workloads[w.WorkloadID]; !ok || !reflect.DeepEqual(old, w) {
			changedWorkloads = append(changedWorkloads, w)
		}
	}
	result := batch{kind: "update"}
	add := func(u *protocol.Update) error {
		sequence++
		u.Header = protocol.Header{Type: "update", ConnectionID: connectionID}
		u.Sequence = sequence
		u.ObservedAt = time.Now().UTC()
		data, err := encode(u)
		if err != nil {
			return err
		}
		result.frames = append(result.frames, data)
		return nil
	}
	// The snapshot page bound also keeps update chunks comfortably below a frame.
	for len(changedUsers) > 0 {
		count := min(protocol.MaxPageItems, len(changedUsers))
		for {
			u := protocol.Update{Users: changedUsers[:count]}
			data, _ := json.Marshal(u)
			if len(data) < protocol.MaxPageBytes {
				if err := add(&u); err != nil {
					return batch{}, sequence, err
				}
				break
			}
			if count == 1 {
				return batch{}, sequence, fmt.Errorf("user exceeds update limits")
			}
			count /= 2
		}
		changedUsers = changedUsers[count:]
	}
	for len(changedWorkloads) > 0 {
		count := min(protocol.MaxPageItems, len(changedWorkloads))
		for {
			u := protocol.Update{Workloads: changedWorkloads[:count]}
			data, _ := json.Marshal(u)
			if len(data) < protocol.MaxPageBytes {
				if err := add(&u); err != nil {
					return batch{}, sequence, err
				}
				break
			}
			if count == 1 {
				return batch{}, sequence, fmt.Errorf("workload exceeds update limits")
			}
			count /= 2
		}
		changedWorkloads = changedWorkloads[count:]
	}
	if force || !reflect.DeepEqual(before.Inventory, after.Inventory) || !reflect.DeepEqual(before.Report, after.Report) || !reflect.DeepEqual(before.CatalogStatus, after.CatalogStatus) {
		if err := add(&protocol.Update{Inventory: &after.Inventory, Report: after.Report, CatalogStatus: &after.CatalogStatus}); err != nil {
			return batch{}, sequence, err
		}
	}
	total := 0
	for _, f := range result.frames {
		total += len(f)
	}
	if total > protocol.MaxSnapshotBytes {
		return batch{}, sequence, fmt.Errorf("pending observations exceed reporting limits")
	}
	return result, sequence, nil
}
