package domain

import (
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
)

type StreamerGrant struct {
	AuthorityID string
	StateID     string
	Workload    protocol.Workload
	TokenHash   string
	Revoked     bool
}

func StreamerStopped(s State, id string) bool {
	for _, intent := range s.Intents {
		target := intent.ActualWorkloadID
		if target == "" {
			target = intent.RequestedWorkloadID
		}
		if intent.Desired == "stopped" && target == id {
			return true
		}
	}
	return false
}

// Retain tombstones even when Stop precedes credential publication or Play reuse resolution.
func RevokeStreamers(s *State) {
	if s.StreamerGrants == nil {
		s.StreamerGrants = map[string]StreamerGrant{}
	}
	revoke := func(id string) {
		if id == "" || s.Authority == nil {
			return
		}
		grant := s.StreamerGrants[id]
		grant.AuthorityID = s.Authority.ID
		grant.StateID = s.Authority.StateID
		grant.Revoked = true
		s.StreamerGrants[id] = grant
	}
	for _, intent := range s.Intents {
		if intent.Desired != "stopped" {
			continue
		}
		target := intent.ActualWorkloadID
		if target == "" {
			target = intent.RequestedWorkloadID
		}
		revoke(target)
	}
	// Incomplete inventory is not evidence of termination.
	if s.Observation.Inventory.Ready && s.Observation.Fault == "" {
		for id, workload := range s.Observation.Workloads {
			if Terminal(workload.State) {
				revoke(id)
			}
		}
	}
}
