package server

import (
	"context"
	"fmt"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
	"reflect"
	"sort"
	"time"
)

func markFault(s *domain.State, reason string) {
	observation := s.Observation
	observation.Fault = reason
	s.Observation = observation
	for id, intent := range s.Intents {
		if intent.Status == "pending" || intent.Status == "accepted" || intent.Status == "pendingStop" {
			intent.Status = "recoveryFault"
			s.Intents[id] = intent
		}
	}
}
func applyResult(s *domain.State, result protocol.Result) error {
	command, ok := s.Commands[result.CommandID]
	if !ok || command.Operation != result.Operation {
		return badMessage("result does not match dispatched command")
	}
	if command.SentAt.IsZero() {
		return badMessage("result received before dispatch")
	}
	if result.Outcome == protocol.Unavailable {
		return nil
	}
	if command.Finished && command.Result == nil && result.Outcome == protocol.Accepted {
		markFault(s, "acceptance arrived after cancellation or expired unknown delivery")
		return nil
	}
	if result.Code == protocol.CommandConflict {
		markFault(s, "command payload conflicts with authority ledger")
		return nil
	}
	if command.Result != nil {
		before := *command.Result
		before.ConnectionID = ""
		after := result
		after.ConnectionID = ""
		if !reflect.DeepEqual(before, after) {
			markFault(s, "command result contradicts recorded outcome")
		}
		return nil
	}
	intent := s.Intents[command.IntentID]
	if result.Outcome == protocol.Accepted && command.Operation == protocol.Play {
		if result.Reused == nil || result.Display == nil || !*result.Reused && result.WorkloadID != command.Command.WorkloadID || *result.Reused && result.WorkloadID == command.Command.WorkloadID {
			markFault(s, "invalid accepted workload alias")
			return nil
		}
		intent.ActualWorkloadID = result.WorkloadID
		if observed, exists := s.Observation.Workloads[result.WorkloadID]; exists && (observed.UserID != intent.UserID || observed.SoftwareID != intent.SoftwareID || observed.Display != *result.Display) {
			markFault(s, "accepted workload ownership or display mismatch")
			return nil
		}
		if intent.Desired == "running" {
			intent.Status = "pending"
			if _, exists := s.Observation.Workloads[result.WorkloadID]; exists {
				intent.Status = "accepted"
			}
		}
	}
	if result.Outcome == protocol.Rejected {
		if command.Operation == protocol.Play {
			intent.Status = "rejected"
		} else if result.Code == protocol.WorkloadNotFound {
			markFault(s, "Stop target missing from node history")
			return nil
		}
	}
	command.Result = &result
	command.Finished = true
	if command.Operation == protocol.Stop && result.Outcome == protocol.Rejected {
		command.RetryAfter = time.Now().UTC().Add(stopRetryDelay(s, command.IntentID))
	}
	s.Commands[command.ID] = command
	s.Intents[intent.ID] = intent
	reconcileIntents(s)
	return nil
}
func reconcileIntents(s *domain.State) {
	observation := s.Observation
	for id, intent := range s.Intents {
		// These are durable decisions, not observational lifecycle states.
		if intent.Status == "recoveryFault" || intent.Status == "rejected" {
			continue
		}
		actual := intent.ActualWorkloadID
		if actual == "" {
			if workload, exists := observation.Workloads[intent.RequestedWorkloadID]; exists {
				if workload.UserID != intent.UserID || workload.SoftwareID != intent.SoftwareID {
					markFault(s, "requested workload identity contradicts ownership")
					return
				}
				intent.ActualWorkloadID = workload.WorkloadID
				actual = workload.WorkloadID
			}
		}
		if workload, exists := observation.Workloads[actual]; exists {
			if workload.UserID != intent.UserID || workload.SoftwareID != intent.SoftwareID {
				markFault(s, "workload alias belongs to another player or game")
				return
			}
			for _, command := range s.Commands {
				if command.IntentID == intent.ID && command.Operation == protocol.Play && command.Result != nil && command.Result.Outcome == protocol.Accepted && command.Result.Display != nil && *command.Result.Display != workload.Display {
					markFault(s, "observed display contradicts acceptance")
					return
				}
			}
			if domain.Terminal(workload.State) {
				intent.Status = workload.State
			} else if intent.Desired == "stopped" {
				intent.Status = "pendingStop"
			} else {
				intent.Status = "accepted"
			}
		}
		s.Intents[id] = intent
	}
}
func (l *authorityLink) pump(ctx context.Context) error {
	a := l.app
	a.mu.Lock()
	if a.link != l {
		a.mu.Unlock()
		return fmt.Errorf("connection fenced")
	}
	if !l.synced || l.snapshot != nil {
		a.mu.Unlock()
		return nil
	}
	var outgoing any
	err := a.repo.Transact(ctx, func(s *domain.State) error {
		if s.Authority == nil || !s.Authority.Enabled {
			return nil
		}
		observation := s.Observation
		if observation.Fault != "" {
			return nil
		}
		now := time.Now().UTC()
		for _, pending := range l.lookups {
			if now.Sub(pending.sent) > protocol.ResultWait {
				return fmt.Errorf("lookup reply timed out")
			}
		}
		commands := make([]domain.Dispatch, 0, len(s.Commands))
		for _, command := range s.Commands {
			commands = append(commands, command)
		}
		sort.Slice(commands, func(i, j int) bool { return commands[i].ID < commands[j].ID })
		// Lookup every sent command after reconnect, including known acceptance, so a
		// restored older authority database cannot silently erase durable command history.
		lookupIDs := []string{}
		pendingIDs := map[string]bool{}
		for _, pending := range l.lookups {
			for _, id := range pending.ids {
				pendingIDs[id] = true
			}
		}
		for _, command := range commands {
			if command.SentAt.IsZero() || pendingIDs[command.ID] {
				continue
			}
			last, sentHere := l.sent[command.ID]
			if !l.lookedUp[command.ID] && (!sentHere || now.Sub(last) >= protocol.ResultWait) {
				lookupIDs = append(lookupIDs, command.ID)
				if len(lookupIDs) == protocol.MaxLookupIDs {
					break
				}
			}
		}
		if len(lookupIDs) > 0 {
			id, err := protocol.NewID()
			if err != nil {
				return err
			}
			outgoing = &protocol.Lookup{Header: protocol.Header{Type: "lookup", ConnectionID: l.id}, RequestID: id, CommandIDs: lookupIDs}
			l.lookups[id] = lookupPending{ids: lookupIDs, sent: now}
			return nil
		}
		if len(l.lookups) > 0 {
			return nil
		}
		// Resolve all uncertain history before dispatching another Play.
		for _, command := range commands {
			if !command.SentAt.IsZero() && !l.lookedUp[command.ID] {
				if _, sentHere := l.sent[command.ID]; !sentHere {
					return nil
				}
			}
		}
		intents := make([]domain.Intent, 0, len(s.Intents))
		for _, intent := range s.Intents {
			if intent.Desired == "stopped" && intent.Status == "pendingStop" {
				intents = append(intents, intent)
			}
		}
		sort.Slice(intents, func(i, j int) bool { return intents[i].Created.Before(intents[j].Created) })
		for _, intent := range intents {
			playPending := false
			for _, command := range commands {
				if command.IntentID != intent.ID || command.Operation != protocol.Play || command.Finished {
					continue
				}
				if command.SentAt.IsZero() {
					command.Finished = true
					s.Commands[command.ID] = command
				} else if l.lookedUp[command.ID] && command.Result == nil && intent.ActualWorkloadID == "" {
					command.Finished = true
					s.Commands[command.ID] = command
				} else {
					playPending = true
				}
			}
			if playPending {
				continue
			}
			if intent.ActualWorkloadID == "" {
				intent.Status = "cancelled"
				s.Intents[intent.ID] = intent
				continue
			}
			workload, known := observation.Workloads[intent.ActualWorkloadID]
			if !known {
				continue
			}
			if domain.Terminal(workload.State) {
				intent.Status = workload.State
				s.Intents[intent.ID] = intent
				continue
			}
			alreadyAccepted := false
			for _, command := range commands {
				if command.IntentID == intent.ID && command.Operation == protocol.Stop && command.Result != nil && command.Result.Outcome == protocol.Accepted {
					alreadyAccepted = true
					break
				}
			}
			if alreadyAccepted {
				continue
			}
			var stop domain.Dispatch
			for _, command := range commands {
				if command.IntentID == intent.ID && command.Operation == protocol.Stop && !command.Finished {
					stop = command
					break
				}
			}
			if stop.ID == "" {
				waiting := false
				for _, command := range commands {
					if command.IntentID == intent.ID && command.Operation == protocol.Stop && command.RetryAfter.After(now) {
						waiting = true
						break
					}
				}
				if waiting {
					continue
				}
				id, err := protocol.NewID()
				if err != nil {
					return err
				}
				stop = domain.Dispatch{ID: id, IntentID: intent.ID, Operation: protocol.Stop, Command: protocol.Command{CommandID: id, WorkloadID: intent.ActualWorkloadID, ExpiresAt: now.Add(protocol.CommandValidity)}}
			}
			if !stop.Command.ExpiresAt.After(now) {
				stop.Finished = true
				stop.RetryAfter = now.Add(stopRetryDelay(s, intent.ID))
				s.Commands[stop.ID] = stop
				continue
			}
			if !stop.SentAt.IsZero() {
				if !l.lookedUp[stop.ID] || now.Sub(l.sent[stop.ID]) < protocol.ResultWait {
					continue
				}
			}
			stop.SentAt = now
			s.Commands[stop.ID] = stop
			l.sent[stop.ID] = now
			l.lookedUp[stop.ID] = false
			outgoing = &protocol.CommandMessage{Header: protocol.Header{Type: "command", ConnectionID: l.id}, Operation: protocol.Stop, Command: stop.Command}
			return nil
		}
		if !a.ready(observation) {
			return nil
		}
		for _, command := range commands {
			if command.Operation != protocol.Play || command.Finished {
				continue
			}
			intent := s.Intents[command.IntentID]
			if intent.Desired != "running" || intent.Status == "recoveryFault" {
				continue
			}
			if !command.Command.ExpiresAt.After(now) {
				if command.SentAt.IsZero() || l.lookedUp[command.ID] {
					command.Finished = true
					s.Commands[command.ID] = command
					intent.Status = "rejected"
					s.Intents[intent.ID] = intent
				}
				continue
			}
			if !command.SentAt.IsZero() && (!l.lookedUp[command.ID] || now.Sub(l.sent[command.ID]) < protocol.ResultWait) {
				continue
			}
			command.SentAt = now
			s.Commands[command.ID] = command
			l.sent[command.ID] = now
			l.lookedUp[command.ID] = false
			outgoing = &protocol.CommandMessage{Header: protocol.Header{Type: "command", ConnectionID: l.id}, Operation: protocol.Play, Command: command.Command}
			return nil
		}
		return nil
	})
	a.mu.Unlock()
	if err != nil {
		return err
	}
	if outgoing != nil {
		return l.write(ctx, outgoing)
	}
	return nil
}

// Persist the retry deadline with each rejected/expired Stop so reconnects and
// service restarts cannot reset the backoff. Accepted Stop remains final.
func stopRetryDelay(s *domain.State, intentID string) time.Duration {
	delay := time.Second
	for _, command := range s.Commands {
		if command.IntentID != intentID || command.Operation != protocol.Stop || !command.Finished {
			continue
		}
		delay *= 2
		if delay >= 30*time.Second {
			return 30 * time.Second
		}
	}
	return delay
}
