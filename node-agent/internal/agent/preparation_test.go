package agent

import (
	"context"
	"errors"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
)

type downloadRuntime struct {
	fakeRuntime
	cached    atomic.Bool
	checks    atomic.Int32
	pulls     atomic.Int32
	checkErr  error
	release   chan struct{}
	cancelled chan struct{}
}

func (r *downloadRuntime) CheckImage(context.Context, Entry) error {
	r.checks.Add(1)
	return r.checkErr
}
func (r *downloadRuntime) ResolveImage(context.Context, Entry) (string, error) {
	if r.cached.Load() {
		return "sha256:cached", nil
	}
	return "", errors.New("missing image")
}
func (r *downloadRuntime) PullImage(ctx context.Context, _ Entry) error {
	r.pulls.Add(1)
	select {
	case <-r.release:
		r.cached.Store(true)
		return nil
	case <-ctx.Done():
		select {
		case r.cancelled <- struct{}{}:
		default:
		}
		return ctx.Err()
	}
}
func downloadManager(t *testing.T, r *downloadRuntime, store *memoryStore) *Manager {
	t.Helper()
	m, err := NewManager(Config{NodeID: "test-node", StartupSeconds: 180, PreparationSeconds: 3600, ReconcileSeconds: 2}, r, fakeCatalog{entries: []Entry{testEntry()}}, nil, store)
	if err != nil {
		t.Fatal(err)
	}
	m.Reconcile(context.Background())
	return m
}
func eventually(t *testing.T, condition func() bool) {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		if condition() {
			return
		}
		time.Sleep(time.Millisecond)
	}
	t.Fatal("condition timed out")
}
func TestSharedPreparationCancellationAndStartupDeadline(t *testing.T) {
	r := &downloadRuntime{release: make(chan struct{}), cancelled: make(chan struct{}, 1)}
	m := downloadManager(t, r, &memoryStore{})
	for _, id := range []string{"a", "b"} {
		c := command("play-"+id, id)
		c.UserID = id
		if _, err := m.Play(context.Background(), c); err != nil {
			t.Fatal(err)
		}
	}
	if m.current("a").State != "preparing" {
		t.Fatal("missing preparing")
	}
	m.Reconcile(context.Background())
	eventually(t, func() bool { return r.pulls.Load() == 1 })
	reuse, err := m.Play(context.Background(), command("repeat", "repeat"))
	if err != nil || reuse.WorkloadID != "repeat" {
		t.Fatal(reuse, err)
	} // alice is a third independent waiter
	m.Reconcile(context.Background())
	if _, err := m.Stop(context.Background(), command("stop-a", "a")); err != nil {
		t.Fatal(err)
	}
	// Simulate an image taking longer than the game startup window.
	_ = m.update("b", func(w *Workload) { w.Created = time.Now().Add(-4 * time.Minute) })
	close(r.release)
	eventually(t, func() bool { return m.current("b").State == "starting" })
	if m.current("a").State != "stopping" || time.Until(m.current("b").Deadline) < 179*time.Second || r.pulls.Load() != 1 {
		t.Fatal("cancellation, sharing or timer failed")
	}
	m.Reconcile(context.Background())
	if m.current("a").State != "stopped" {
		t.Fatal("cancelled download started")
	}
}
func TestRegistryOutageBlocksCachedAndMissingLaunches(t *testing.T) {
	for _, cached := range []bool{false, true} {
		r := &downloadRuntime{checkErr: &CommandError{Code: protocol.RegistryDenied, Message: "denied"}}
		r.cached.Store(cached)
		m := downloadManager(t, r, &memoryStore{})
		result, err := m.Play(context.Background(), command("play", "work"))
		if err == nil || result.Code != protocol.RegistryDenied || len(m.Snapshot().Workloads) != 0 || r.pulls.Load() != 0 {
			t.Fatal(result, err)
		}
	}
}
func TestCachedLaunchRechecksWithoutPull(t *testing.T) {
	r := &downloadRuntime{}
	r.cached.Store(true)
	m := downloadManager(t, r, &memoryStore{})
	for _, id := range []string{"one", "two"} {
		c := command("play-"+id, id)
		c.UserID = id
		if _, err := m.Play(context.Background(), c); err != nil {
			t.Fatal(err)
		}
		if m.current(id).State != "starting" {
			t.Fatal("cache entered preparation")
		}
	}
	if r.checks.Load() != 2 || r.pulls.Load() != 0 {
		t.Fatal("cache bypassed check or pulled")
	}
}
func TestPreparationRestartAndOriginalTimeout(t *testing.T) {
	r := &downloadRuntime{release: make(chan struct{}), cancelled: make(chan struct{}, 1)}
	store := &memoryStore{}
	m := downloadManager(t, r, store)
	if _, err := m.Play(context.Background(), command("play", "work")); err != nil {
		t.Fatal(err)
	}
	deadline := m.current("work").Deadline
	restarted := downloadManager(t, r, store)
	eventually(t, func() bool { return r.pulls.Load() == 1 })
	if restarted.current("work").Deadline != deadline {
		t.Fatal("restart extended timeout")
	}
	_, _ = restarted.Stop(context.Background(), command("stop", "work"))
	select {
	case <-r.cancelled:
	case <-time.After(time.Second):
		t.Fatal("last waiter did not cancel pull")
	}
}
func TestLateCompletionAfterStopNeverStarts(t *testing.T) {
	r := &downloadRuntime{release: make(chan struct{}), cancelled: make(chan struct{}, 1)}
	m := downloadManager(t, r, &memoryStore{})
	_, _ = m.Play(context.Background(), command("play", "work"))
	m.Reconcile(context.Background())
	eventually(t, func() bool { return r.pulls.Load() == 1 })
	_, _ = m.Stop(context.Background(), command("stop", "work"))
	close(r.release)
	m.Reconcile(context.Background())
	if m.current("work").State != "stopped" || r.creates != 0 {
		t.Fatal("late pull launched stopped workload")
	}
}

type failedDownloadRuntime struct{ downloadRuntime }

func (r *failedDownloadRuntime) PullImage(context.Context, Entry) error {
	return errors.New("no space left on device")
}
func TestPreparationDiskFailureAndTimeout(t *testing.T) {
	for _, expired := range []bool{false, true} {
		runtime := &failedDownloadRuntime{}
		manager, err := NewManager(Config{NodeID: "test-node", StartupSeconds: 180, PreparationSeconds: 3600, ReconcileSeconds: 2}, runtime, fakeCatalog{entries: []Entry{testEntry()}}, nil, &memoryStore{})
		if err != nil {
			t.Fatal(err)
		}
		manager.Reconcile(context.Background())
		_, err = manager.Play(context.Background(), command("play", "work"))
		if err != nil {
			t.Fatal(err)
		}
		if expired {
			_ = manager.update("work", func(w *Workload) { w.Deadline = time.Now().Add(-time.Second) })
		}
		manager.Reconcile(context.Background())
		eventually(t, func() bool { return manager.current("work").State == "stopping" })
		manager.Reconcile(context.Background())
		w := manager.current("work")
		if w.State != "failed" || runtime.creates != 0 {
			t.Fatal(w)
		}
		if expired && w.Reason != "preparationTimeout" {
			t.Fatal(w)
		}
	}
}

func TestSameDigestAcrossRepositoriesSharesPreparation(t *testing.T) {
	runtime := &downloadRuntime{release: make(chan struct{}), cancelled: make(chan struct{}, 1)}
	manager := downloadManager(t, runtime, &memoryStore{})
	second := testEntry()
	second.Definition.ID = "second-game"
	second.Definition.Image = strings.Replace(second.Definition.Image, "kumori/openarena@", "mirrored/openarena@", 1)
	manager.catalog = fakeCatalog{entries: []Entry{testEntry(), second}}
	first := command("play-first", "first")
	secondCommand := command("play-second", "second")
	secondCommand.SoftwareID = second.Definition.ID
	for _, c := range []Command{first, secondCommand} {
		if _, err := manager.Play(context.Background(), c); err != nil {
			t.Fatal(err)
		}
	}
	manager.Reconcile(context.Background())
	eventually(t, func() bool { return runtime.pulls.Load() == 1 })
	close(runtime.release)
	eventually(t, func() bool {
		return manager.current("first").State == "starting" && manager.current("second").State == "starting"
	})
	if runtime.pulls.Load() != 1 {
		t.Fatal("same digest downloaded twice")
	}
}
