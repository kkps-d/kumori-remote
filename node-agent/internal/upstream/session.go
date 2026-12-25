package upstream

import (
	"context"
	"errors"
	"sync"
	"time"

	"github.com/coder/websocket"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
)

type writeResult struct {
	kind string
	err  error
}

func (c *Client) session(parent context.Context, conn *websocket.Conn, id string, admission *agent.Admission, catalogReady <-chan struct{}) (synchronized bool, sessionErr error) {
	ctx, cancel := context.WithCancel(parent)
	var workers sync.WaitGroup
	defer func() {
		admission.Close()
		cancel()
		var f *failure
		if errors.As(sessionErr, &f) {
			_ = conn.Close(f.code, f.reason)
		}
		conn.CloseNow()
		workers.Wait()
	}()
	failures := make(chan error, 1)
	fail := func(err error) {
		// Fence in the detecting worker, even if snapshot encoding currently
		// occupies the coordinator. No delayed old-socket Play may commit.
		admission.Close()
		select {
		case failures <- err:
		default:
		}
	}
	incoming := make(chan any, protocol.MaxPendingAdmissions)
	tasks := make(chan batch, 1)
	written := make(chan writeResult, 1)
	jobs := make(chan (<-chan agent.AdmissionReply), protocol.MaxPendingAdmissions)
	replies := make(chan agent.AdmissionReply, protocol.MaxPendingAdmissions)
	workers.Add(4)
	go func() {
		defer workers.Done()
		for {
			kind, data, err := readMessage(ctx, conn)
			if err != nil {
				fail(err)
				return
			}
			if kind != websocket.MessageText {
				fail(invalid("binary management frames are unsupported"))
				return
			}
			message, err := protocol.Decode(data)
			if err != nil {
				fail(invalid("invalid management frame"))
				return
			}
			select {
			case incoming <- message:
			case <-ctx.Done():
				return
			default:
				fail(transient("incoming management queue overflow"))
				return
			}
		}
	}()
	go func() {
		defer workers.Done()
		for {
			select {
			case <-ctx.Done():
				return
			case b := <-tasks:
				var err error
				for _, data := range b.frames {
					writeCtx, stop := context.WithTimeout(ctx, c.writeTimeout)
					err = conn.Write(writeCtx, websocket.MessageText, data)
					stop()
					if err != nil {
						break
					}
				}
				if err != nil {
					admission.Close()
				}
				select {
				case written <- writeResult{kind: b.kind, err: err}:
				case <-ctx.Done():
					return
				}
				if err != nil {
					return
				}
			}
		}
	}()
	go func() {
		defer workers.Done()
		for {
			select {
			case <-ctx.Done():
				return
			case job := <-jobs:
				select {
				case reply := <-job:
					select {
					case replies <- reply:
					case <-ctx.Done():
						return
					}
				case <-ctx.Done():
					return
				}
			}
		}
	}()
	go func() {
		defer workers.Done()
		ticker := time.NewTicker(c.pingInterval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				pingCtx, stop := context.WithTimeout(ctx, c.pongTimeout-c.pingInterval)
				err := conn.Ping(pingCtx)
				stop()
				if err != nil {
					fail(transient("upstream heartbeat timed out"))
					return
				}
			}
		}
	}()
	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()
	phase := "preparing"
	needInventory := time.Now().UTC()
	syncDeadline := time.Now().Add(c.snapshotTimeout)
	c.manager.RequestReconcile()
	var last agent.Observation
	var sequence uint64
	var snapshotID string
	var snapshotSequence uint64
	var ackDeadline time.Time
	var pending []any
	var busy bool
	var inflight int
	artworkStarted := false
	dirty := true
	lastPublication := time.Time{}
	connectedAt := time.Now().UTC()
	startSnapshot := func() {
		phase = "preparing"
		needInventory = time.Now().UTC()
		syncDeadline = time.Now().Add(c.snapshotTimeout)
		ackDeadline = time.Time{}
		c.manager.RequestReconcile()
		c.status("synchronizing", "", nil)
	}
	send := func(b batch) { busy = true; tasks <- b }
	for {
		select {
		case <-ctx.Done():
			return synchronized, ctx.Err()
		case err := <-failures:
			return synchronized, err
		case result := <-written:
			busy = false
			if result.err != nil {
				return synchronized, result.err
			}
			if result.kind == "snapshot" && phase == "snapshot" {
				phase = "awaiting_ack"
				ackDeadline = time.Now().Add(c.ackTimeout)
			}
			if result.kind == "update" || result.kind == "fresh" {
				lastPublication = time.Now()
			}
			if result.kind == "fresh" && phase == "publishing_fresh" {
				phase = "ready"
				if !artworkStarted {
					artworkStarted = true
					workers.Add(2)
					go func() { defer workers.Done(); c.publishStreamers(ctx, id) }()
					go func() { defer workers.Done(); c.publishArtwork(ctx, id) }()
					if c.manager.LobbiesEnabled() {
						workers.Add(1)
						go func() { defer workers.Done(); c.publishLobbies(ctx, id) }()
					}
				}
				synchronized = true
				now := time.Now().UTC()
				c.manager.SetUpstream(agent.UpstreamStatus{State: "connected", ConnectedAt: &connectedAt, SynchronizedAt: &now})
			}
		case reply := <-replies:
			inflight--
			if reply.Err != nil {
				if errors.Is(reply.Err, agent.ErrConnectionFenced) {
					return synchronized, transient("management admission was fenced")
				}
				return synchronized, transient("command history unavailable; repair local storage")
			}
			if len(pending) >= protocol.MaxPendingAdmissions {
				return synchronized, transient("command result queue overflow")
			}
			if reply.Result != nil {
				pending = append(pending, reply.Result)
			} else if reply.Lookup != nil {
				pending = append(pending, reply.Lookup)
			} else {
				return synchronized, transient("management admission returned no outcome")
			}
			dirty = true
		case message := <-incoming:
			switch m := message.(type) {
			case *protocol.SnapshotAck:
				if m.ConnectionID != id || (phase != "snapshot" && phase != "awaiting_ack") || m.SnapshotID != snapshotID || m.Sequence != snapshotSequence {
					return synchronized, invalid("unexpected snapshot acknowledgement")
				}
				ackDeadline = time.Time{}
				phase = "fresh"
				needInventory = time.Now().UTC()
				c.manager.RequestReconcile()
				dirty = true
			case *protocol.Resync:
				if m.ConnectionID != id {
					return synchronized, invalid("unexpected resynchronization request")
				}
				// Several updates already in the writer can each elicit resync.
				// One pending/in-flight full snapshot satisfies those requests.
				if phase == "ready" || phase == "publishing_fresh" || phase == "fresh" {
					startSnapshot()
				}
			case *protocol.CommandMessage:
				// A catalog resnapshot does not revoke this connection's established admission.
				if m.ConnectionID != id || !synchronized && phase != "publishing_fresh" {
					return synchronized, invalid("command received before synchronization")
				}
				if inflight >= protocol.MaxPendingAdmissions {
					return synchronized, transient("management admission queue overflow")
				}
				reply, err := admission.Command(*m)
				if err != nil {
					return synchronized, transient("management admission unavailable")
				}
				jobs <- reply
				inflight++
			case *protocol.Lookup:
				if m.ConnectionID != id {
					return synchronized, invalid("lookup connection identity mismatch")
				}
				if inflight >= protocol.MaxPendingAdmissions {
					return synchronized, transient("management admission queue overflow")
				}
				reply, err := admission.Lookup(*m)
				if err != nil {
					return synchronized, transient("management lookup unavailable")
				}
				jobs <- reply
				inflight++
			case *protocol.Error:
				if m.ConnectionID != "" && m.ConnectionID != id {
					return synchronized, invalid("error connection identity mismatch")
				}
				switch m.Code {
				case protocol.ErrorUnavailable:
					return synchronized, transient("front desk temporarily unavailable")
				default:
					return synchronized, invalid("front desk reported a management protocol error")
				}
			default:
				return synchronized, invalid("unexpected front-desk message")
			}
		case <-c.manager.Changes():
			dirty = true
		case <-ticker.C:
		}
		now := time.Now()
		if phase != "ready" && now.After(syncDeadline) {
			return synchronized, transient("management synchronization timed out")
		}
		if !ackDeadline.IsZero() && now.After(ackDeadline) {
			return synchronized, transient("snapshot acknowledgement timed out")
		}
		if busy {
			continue
		}
		if len(pending) > 0 {
			data, err := encode(pending[0])
			if err != nil {
				return synchronized, invalid("command reply failed wire validation")
			}
			pending = pending[1:]
			send(batch{kind: "reply", frames: [][]byte{data}})
			continue
		}
		if phase == "ready" && !dirty && time.Since(lastPublication) < c.publishInterval {
			continue
		}
		o := c.manager.Observation()
		if phase == "preparing" {
			select {
			case <-catalogReady:
			default:
				continue
			}
			if o.InventoryObservedAt.Before(needInventory) {
				continue
			}
			b, sid, err := snapshot(o, id, sequence+1)
			if err != nil {
				return synchronized, oversized("cannot report retained history within protocol limits; inspect local records")
			}
			sequence++
			snapshotSequence = sequence
			snapshotID = sid
			last = o
			dirty = false
			phase = "snapshot"
			send(b)
			continue
		}
		if phase == "snapshot" || phase == "awaiting_ack" {
			continue
		}
		if phase == "fresh" && o.InventoryObservedAt.Before(needInventory) {
			continue
		}
		if o.CatalogStatus.Revision != last.CatalogStatus.Revision {
			startSnapshot()
			continue
		}
		force := phase == "fresh" || time.Since(lastPublication) >= c.publishInterval
		if dirty || force {
			b, next, err := updates(last, o, id, sequence, force)
			if err != nil {
				return synchronized, oversized("cannot report state changes within protocol limits")
			}
			last = o
			dirty = false
			sequence = next
			if len(b.frames) > 0 {
				if phase == "fresh" {
					phase = "publishing_fresh"
					b.kind = "fresh"
				}
				send(b)
			}
		}
	}
}
