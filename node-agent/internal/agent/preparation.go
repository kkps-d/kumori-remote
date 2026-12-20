package agent

import (
	"context"
	"fmt"
	"strings"
	"time"
)

type preparation struct {
	cancel  context.CancelFunc
	waiters map[string]bool
}

// Called under mu after durable Stop, so even a transport ignoring cancellation
// cannot turn a cancelled workload back into a launch.
func (m *Manager) cancelPreparationsLocked() {
	for image, job := range m.preparations {
		for id := range job.waiters {
			if m.state.Workloads[id].State != "preparing" {
				delete(job.waiters, id)
			}
		}
		if len(job.waiters) == 0 {
			job.cancel()
			delete(m.preparations, image)
		}
	}
}
func (m *Manager) prepareImage(ctx context.Context, w Workload) {
	m.mu.Lock()
	if m.state.Workloads[w.ID].State != "preparing" {
		m.mu.Unlock()
		return
	}
	image := strings.SplitN(w.Entry.Definition.Image, "@", 2)[1]
	if job := m.preparations[image]; job != nil {
		job.waiters[w.ID] = true
		m.mu.Unlock()
		return
	}
	ctx, cancel := context.WithCancel(ctx)
	job := &preparation{cancel: cancel, waiters: map[string]bool{w.ID: true}}
	m.preparations[image] = job
	m.preparationWorkers.Add(1)
	m.mu.Unlock()
	go func() {
		defer m.preparationWorkers.Done()
		defer cancel()
		source, ok := m.runtime.(ImageSource)
		var imageID string
		var err error
		if !ok {
			err = fmt.Errorf("runtime image transport unavailable")
		} else {
			err = source.CheckImage(ctx, w.Entry)
			if err == nil {
				imageID, err = m.runtime.ResolveImage(ctx, w.Entry)
				if err != nil {
					err = source.PullImage(ctx, w.Entry)
					if err == nil {
						imageID, err = m.runtime.ResolveImage(ctx, w.Entry)
					}
				}
			}
		}
		m.mu.Lock()
		defer m.mu.Unlock()
		if m.preparations[image] != job {
			return
		}
		delete(m.preparations, image)
		if ctx.Err() != nil {
			return
		}
		next := clone(m.state)
		now := time.Now().UTC()
		for id := range job.waiters {
			current := next.Workloads[id]
			if current.State != "preparing" {
				continue
			}
			if !now.Before(current.Deadline) {
				current.State = "stopping"
				current.Failure = true
				current.Reason = "preparationTimeout"
			} else if err != nil {
				current.State = "stopping"
				current.Failure = true
				current.Reason = "imagePreparationFailed"
				current.Diagnostic = err.Error()
			} else {
				current.State = "starting"
				current.ImageID = imageID
				current.Deadline = now.Add(m.config.StartupTimeout())
			}
			current.Updated = now
			next.Workloads[id] = current
		}
		if failure := m.store.Save(next); failure != nil {
			m.storageError = "could not persist image preparation: " + failure.Error()
			return
		}
		m.state = next
		m.notify()
		select {
		case m.reconcileRequested <- struct{}{}:
		default:
		}
	}()
}
