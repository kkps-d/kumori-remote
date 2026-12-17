package agent

import (
	"time"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
)

// UpstreamStatus is local operator information, never part of wire reports.
type UpstreamStatus struct {
	State          string     `json:"state"`
	Reason         string     `json:"reason,omitempty"`
	ChangedAt      time.Time  `json:"changedAt"`
	ConnectedAt    *time.Time `json:"connectedAt,omitempty"`
	SynchronizedAt *time.Time `json:"synchronizedAt,omitempty"`
	RetryAt        *time.Time `json:"retryAt,omitempty"`
}

type Observation struct {
	Users               []protocol.User
	Workloads           []protocol.Workload
	Catalog             []protocol.CatalogEntry
	Inventory           protocol.Check
	Report              *protocol.Report
	CatalogStatus       protocol.CatalogStatus
	ObservedAt          time.Time
	InventoryObservedAt time.Time
}

// All collections and their metadata are frozen under the same state lock.
func (m *Manager) Observation() Observation {
	m.mu.Lock()
	defer m.mu.Unlock()
	s := m.snapshotLocked()
	o := Observation{
		Inventory: WireCheck(s.Inventory), Report: WireReport(s.Report),
		ObservedAt: time.Now().UTC(), InventoryObservedAt: m.observed,
		CatalogStatus: clone(m.catalogStatus), Users: []protocol.User{},
		Workloads: []protocol.Workload{}, Catalog: []protocol.CatalogEntry{},
	}
	if o.CatalogStatus.ObservedAt == nil || time.Since(*o.CatalogStatus.ObservedAt) > protocol.CatalogMaxAge {
		o.CatalogStatus.Available = false
		o.CatalogStatus.Reason = "catalog has no current successful observation"
	}
	for _, u := range s.Users {
		o.Users = append(o.Users, WireUser(u))
	}
	for _, w := range s.Workloads {
		o.Workloads = append(o.Workloads, WireWorkload(w))
	}
	for _, e := range m.catalogEntries {
		o.Catalog = append(o.Catalog, WireCatalog(e))
	}
	return o
}

func (m *Manager) notify() {
	select {
	case m.changes <- struct{}{}:
	default:
	}
}
func (m *Manager) Changes() <-chan struct{} { return m.changes }
func (m *Manager) RequestReconcile() {
	select {
	case m.reconcileRequested <- struct{}{}:
	default:
	}
}
func (m *Manager) SetUpstream(status UpstreamStatus) {
	m.mu.Lock()
	defer m.mu.Unlock()
	status.ChangedAt = time.Now().UTC()
	m.upstream = clone(status)
}
