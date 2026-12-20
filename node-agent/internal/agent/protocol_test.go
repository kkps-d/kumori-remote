package agent

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"strings"
	"testing"
	"time"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
)

type blockingCatalog struct {
	entered chan struct{}
	release chan struct{}
	entry   Entry
}

func (c blockingCatalog) List(ctx context.Context) ([]Entry, error) {
	select {
	case c.entered <- struct{}{}:
	default:
	}
	select {
	case <-c.release:
		return []Entry{clone(c.entry)}, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}
func remotePlay(t *testing.T, connectionID, id string) protocol.CommandMessage {
	t.Helper()
	entry := testEntry()
	revision, err := CatalogRevision([]Entry{entry})
	if err != nil {
		t.Fatal(err)
	}
	return protocol.CommandMessage{Header: protocol.Header{Type: "command", ConnectionID: connectionID}, Operation: protocol.Play, Command: protocol.Command{CommandID: id, WorkloadID: "work-" + id, UserID: "alice", SoftwareID: "openarena", SoftwareVersion: entry.Definition.Version, CatalogRevision: revision, ExpiresAt: time.Now().UTC().Add(time.Minute)}}
}
func lookupMessage(connectionID, id string) protocol.Lookup {
	return protocol.Lookup{Header: protocol.Header{Type: "lookup", ConnectionID: connectionID}, RequestID: "request-" + id, CommandIDs: []string{id}}
}
func receive(t *testing.T, ch <-chan AdmissionReply) AdmissionReply {
	t.Helper()
	select {
	case reply := <-ch:
		return reply
	case <-time.After(3 * time.Second):
		t.Fatal("admission did not complete")
		return AdmissionReply{}
	}
}
func waitEntered(t *testing.T, c blockingCatalog) {
	t.Helper()
	select {
	case <-c.entered:
	case <-time.After(3 * time.Second):
		t.Fatal("catalog fetch did not start")
	}
}
func TestLookupIsBarrierBehindCommandAndReplaysAfterReconnect(t *testing.T) {
	m, _, store := testManager(t)
	cat := blockingCatalog{entered: make(chan struct{}, 1), release: make(chan struct{}), entry: testEntry()}
	m.catalog = cat
	connection, err := m.ActivateConnection("connection-1")
	if err != nil {
		t.Fatal(err)
	}
	defer connection.Close()
	command, err := connection.Command(remotePlay(t, "connection-1", "first"))
	if err != nil {
		t.Fatal(err)
	}
	waitEntered(t, cat)
	lookup, err := connection.Lookup(lookupMessage("connection-1", "first"))
	if err != nil {
		t.Fatal(err)
	}
	select {
	case <-lookup:
		t.Fatal("lookup passed a pending command")
	default:
	}
	close(cat.release)
	accepted := receive(t, command)
	observed := receive(t, lookup)
	if accepted.Err != nil || accepted.Result == nil || accepted.Result.Outcome != protocol.Accepted || observed.Err != nil || observed.Lookup.Results[0].Status != "accepted" {
		t.Fatalf("barrier lost accepted outcome: %+v %+v", accepted, observed)
	}
	if _, err := protocol.Encode(observed.Lookup); err != nil {
		t.Fatal(err)
	}
	restored, err := NewManager(m.config, m.runtime, m.catalog, nil, store)
	if err != nil {
		t.Fatal(err)
	}
	next, err := restored.ActivateConnection("connection-2")
	if err != nil {
		t.Fatal(err)
	}
	defer next.Close()
	query, err := next.Lookup(lookupMessage("connection-2", "first"))
	if err != nil {
		t.Fatal(err)
	}
	reply := receive(t, query)
	if reply.Lookup == nil || reply.Lookup.Results[0].Result.ConnectionID != "connection-2" {
		t.Fatal("lookup did not restore original result with new delivery identity")
	}
	if _, err := protocol.Encode(reply.Lookup); err != nil {
		t.Fatal(err)
	}
}
func TestReplacementFencesInFlightAndQueuedMutations(t *testing.T) {
	m, _, store := testManager(t)
	cat := blockingCatalog{entered: make(chan struct{}, 1), release: make(chan struct{}), entry: testEntry()}
	m.catalog = cat
	old, _ := m.ActivateConnection("old")
	defer old.Close()
	first, err := old.Command(remotePlay(t, "old", "first"))
	if err != nil {
		t.Fatal(err)
	}
	waitEntered(t, cat)
	queued, err := old.Command(remotePlay(t, "old", "queued"))
	if err != nil {
		t.Fatal(err)
	}
	query, err := old.Lookup(lookupMessage("old", "first"))
	if err != nil {
		t.Fatal(err)
	}
	replacement, _ := m.ActivateConnection("new")
	defer replacement.Close()
	close(cat.release)
	for _, ch := range []<-chan AdmissionReply{first, queued, query} {
		if reply := receive(t, ch); !errors.Is(reply.Err, ErrConnectionFenced) {
			t.Fatalf("old connection not fenced: %+v", reply)
		}
	}
	if len(store.state.Workloads) != 0 || len(store.state.Commands) != 0 {
		t.Fatal("superseded connection changed durable state")
	}
	if _, err := old.Command(remotePlay(t, "old", "late")); !errors.Is(err, ErrConnectionFenced) {
		t.Fatal("superseded queue still open")
	}
	fresh, err := replacement.Command(remotePlay(t, "new", "fresh"))
	if err != nil {
		t.Fatal(err)
	}
	if result := receive(t, fresh); result.Result == nil || result.Result.Outcome != protocol.Accepted {
		t.Fatalf("replacement could not launch: %+v", result)
	}
	old.Close()
	query, err = replacement.Lookup(lookupMessage("new", "fresh"))
	if err != nil {
		t.Fatal(err)
	}
	if result := receive(t, query); result.Lookup == nil || result.Lookup.Results[0].Status != "accepted" {
		t.Fatal("closing old connection fenced its replacement")
	}
}
func TestAdmissionOverflowIsBoundedAndClosingDoesNotAcceptQueuedWork(t *testing.T) {
	m, _, store := testManager(t)
	cat := blockingCatalog{entered: make(chan struct{}, 1), release: make(chan struct{}), entry: testEntry()}
	m.catalog = cat
	connection, _ := m.ActivateConnection("connection")
	defer connection.Close()
	first, err := connection.Command(remotePlay(t, "connection", "first"))
	if err != nil {
		t.Fatal(err)
	}
	waitEntered(t, cat)
	pending := make([]<-chan AdmissionReply, 0, protocol.MaxPendingAdmissions)
	for range protocol.MaxPendingAdmissions {
		ch, err := connection.Lookup(lookupMessage("connection", "first"))
		if err != nil {
			t.Fatal(err)
		}
		pending = append(pending, ch)
	}
	if _, err := connection.Lookup(lookupMessage("connection", "first")); !errors.Is(err, ErrAdmissionQueueFull) {
		t.Fatal("queue exceeded limit")
	}
	connection.Close()
	if result := receive(t, first); result.Err == nil {
		t.Fatal("closed connection accepted pending Play")
	}
	for _, ch := range pending {
		if result := receive(t, ch); !errors.Is(result.Err, ErrConnectionFenced) {
			t.Fatalf("closed lookup returned observation: %+v", result)
		}
	}
	if len(store.state.Commands) != 0 || len(store.state.Workloads) != 0 {
		t.Fatal("closed connection changed state")
	}
}
func TestRemoteAndLocalCommandsShareExclusionAndHistory(t *testing.T) {
	m, _, _ := testManager(t)
	local := command("local", "existing")
	local.Display = &DisplayOverrides{FPS: integer(45)}
	if _, err := m.Play(context.Background(), local); err != nil {
		t.Fatal(err)
	}
	connection, _ := m.ActivateConnection("connection")
	defer connection.Close()
	remote := remotePlay(t, "connection", "remote")
	remote.Command.Display = &protocol.DisplayOverrides{FPS: integer(120)}
	pending, err := connection.Command(remote)
	if err != nil {
		t.Fatal(err)
	}
	reply := receive(t, pending)
	if reply.Result == nil || reply.Result.WorkloadID != "existing" || reply.Result.Reused == nil || !*reply.Result.Reused || reply.Result.Display.FPS != 45 {
		t.Fatalf("remote did not reuse local workload: %+v", reply)
	}
	lookup, err := connection.Lookup(lookupMessage("connection", "local"))
	if err != nil {
		t.Fatal(err)
	}
	if reply := receive(t, lookup); reply.Lookup == nil || reply.Lookup.Results[0].Status != "accepted" {
		t.Fatal("local command missing from shared history")
	}
	stop := protocol.CommandMessage{Header: protocol.Header{Type: "command", ConnectionID: "connection"}, Operation: protocol.Stop, Command: protocol.Command{CommandID: "stop", WorkloadID: "existing", ExpiresAt: time.Now().UTC().Add(time.Minute)}}
	pending, err = connection.Command(stop)
	if err != nil {
		t.Fatal(err)
	}
	result := receive(t, pending)
	if result.Result == nil || result.Result.Display != nil || result.Result.Reused != nil || m.current("existing").State != "stopping" {
		t.Fatal("remote stop did not use shared manager")
	}
}
func TestProjectionExcludesLocalRuntimeAndSecrets(t *testing.T) {
	m, _, _ := testManager(t)
	launchRunning(t, m, "work")
	w := m.current("work")
	w.Diagnostic = "token-secret /private/player/path"
	w.Entry.Definition.Launch.Environment = map[string]string{"PASSWORD": "secret"}
	raw, err := json.Marshal(WireWorkload(w))
	if err != nil {
		t.Fatal(err)
	}
	for _, excluded := range []string{"agentUrl", "catalogEntry", "container_image", "PASSWORD", "token-secret", "/private/player/path", "/opt/openarena", "192.168"} {
		if strings.Contains(string(raw), excluded) {
			t.Fatalf("projection leaked %s", excluded)
		}
	}
	entry, err := json.Marshal(WireCatalog(w.Entry))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(entry), "mount") || strings.Contains(string(entry), "PASSWORD") {
		t.Fatal("catalog projection leaked runtime options")
	}
	if WireReport(Report{}) != nil {
		t.Fatal("invented a resource sample")
	}
	original := Report{Observed: time.Now().UTC(), SampleIntervalSeconds: 5, CPUCores: 8, CPUError: "/private/path secret", Checks: map[string]Check{"docker": {Reason: "/private/path secret"}}, GPUs: []GPU{{Error: "/private/path secret"}}}
	report := WireReport(original)
	if report.ObservedAt != original.Observed {
		t.Fatal("projection changed sample time")
	}
	if raw, _ := json.Marshal(report); strings.Contains(string(raw), "/private/path") {
		t.Fatal("report leaked raw adapter error")
	}
	update := protocol.Update{Header: protocol.Header{Type: "update", ConnectionID: "connection"}, Sequence: 1, ObservedAt: time.Now().UTC(), Report: report}
	if _, err := protocol.Encode(&update); err != nil {
		t.Fatal(err)
	}
	report.Checks["docker"] = protocol.Check{Ready: true}
	if reflect.DeepEqual(original.Checks["docker"], Check{Ready: true}) {
		t.Fatal("projection aliases local state")
	}
}

func TestWireCheckPreservesOnlyOwnershipSentinel(t *testing.T) {
	for _, detail := range []string{"", protocol.InventoryOwnershipConflictReason, "private path /srv/secret"} {
		got := WireCheck(Check{Reason: detail})
		want := safeDetail(detail)
		if detail == protocol.InventoryOwnershipConflictReason {
			want = detail
		}
		if got.Ready || got.Reason != want {
			t.Fatalf("wire check: got %+v, want reason %q", got, want)
		}
	}
}
