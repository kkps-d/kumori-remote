package agent

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"
)

type idleMonitor struct{}

func (idleMonitor) Sample(context.Context) Report { return Report{} }

type pausedRemovalRuntime struct {
	mu      sync.Mutex
	base    *fakeRuntime
	entered chan struct{}
	release chan struct{}
	once    sync.Once
}

func (r *pausedRemovalRuntime) Inventory(ctx context.Context) ([]Container, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	values, err := r.base.Inventory(ctx)
	return append([]Container(nil), values...), err
}
func (r *pausedRemovalRuntime) ResolveImage(ctx context.Context, e Entry) (string, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.base.ResolveImage(ctx, e)
}
func (r *pausedRemovalRuntime) Create(ctx context.Context, w Workload) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.base.Create(ctx, w)
}
func (r *pausedRemovalRuntime) Start(ctx context.Context, w Workload) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.base.Start(ctx, w)
}
func (r *pausedRemovalRuntime) Ready(ctx context.Context, w Workload) (bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.base.Ready(ctx, w)
}
func (r *pausedRemovalRuntime) Remove(ctx context.Context, w Workload) (bool, error) {
	if w.ID == "first" {
		r.once.Do(func() { close(r.entered) })
		select {
		case <-r.release:
		case <-ctx.Done():
			return false, ctx.Err()
		}
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.base.Remove(ctx, w)
}
func TestSlowRuntimeMutationDoesNotBlockInventoryOrOtherPlayers(t *testing.T) {
	m, base, _ := testManager(t)
	launchRunning(t, m, "first")
	runtime := &pausedRemovalRuntime{base: base, entered: make(chan struct{}), release: make(chan struct{})}
	m.runtime = runtime
	m.monitor = idleMonitor{}
	m.config.ReconcileSeconds = 1
	m.config.MonitorSeconds = 1
	if _, err := m.Stop(context.Background(), command("stop-first", "first")); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { defer close(done); m.Run(ctx) }()
	defer func() {
		cancel()
		close(runtime.release)
		select {
		case <-done:
		case <-time.After(3 * time.Second):
			t.Error("runtime workers did not stop")
		}
	}()
	select {
	case <-runtime.entered:
	case <-time.After(3 * time.Second):
		t.Fatal("removal did not start")
	}
	first := m.Observation().InventoryObservedAt
	deadline := time.Now().Add(3 * time.Second)
	for !m.Observation().InventoryObservedAt.After(first) {
		if time.Now().After(deadline) {
			t.Fatal("inventory blocked by Stop")
		}
		time.Sleep(10 * time.Millisecond)
	}
	next := command("play-second", "second")
	next.UserID = "bob"
	if result, err := m.Play(context.Background(), next); err != nil || result.Outcome != "accepted" {
		t.Fatal("unrelated player blocked", result, err)
	}
}

type retryRemovalRuntime struct {
	*fakeRuntime
	attempts int
}

func (r *retryRemovalRuntime) Remove(ctx context.Context, w Workload) (bool, error) {
	r.attempts++
	if r.attempts == 1 {
		return true, errors.New("removal failed after forced exit")
	}
	return r.fakeRuntime.Remove(ctx, w)
}
func TestForcedStopEvidenceSurvivesRemovalRetryAndReopen(t *testing.T) {
	m, base, store := testManager(t)
	launchRunning(t, m, "first")
	m.runtime = &retryRemovalRuntime{fakeRuntime: base}
	if _, err := m.Stop(context.Background(), command("stop-first", "first")); err != nil {
		t.Fatal(err)
	}
	m.Reconcile(context.Background())
	if w := m.current("first"); !w.Forced || w.Terminal() {
		t.Fatalf("lost failed removal evidence: %+v", w)
	}
	reopened, err := NewManager(m.config, base, m.catalog, nil, store)
	if err != nil {
		t.Fatal(err)
	}
	reopened.Reconcile(context.Background())
	if w := reopened.current("first"); !w.Forced || !w.Terminal() {
		t.Fatalf("lost terminal evidence: %+v", w)
	}
}
