# Storage and retention follow-up proposal

The targeted follow-up removes idle observation cloning, projects wire records
without copying private launch data, acknowledges streamer publication once per
connection, updates SQLite indexed fields on upsert, and reapplies connection
pragmas after pool replacement. These do not establish bounded durable history.

## Proposed refactor boundary

Introduce repository operations for account/session authorization, workload
projections and command lookup instead of reading the entire deployment for each
request. Keep a transaction-scoped generation fence for authorization and mutation.
Move artwork blob insertion outside App.mu only after that fence can be checked
atomically with the artwork mapping commit. Maintain lock order consistently;
simply taking App.mu inside the existing store authorization callback introduces
an inversion against other App-to-store transactions.

Migrate one read path at a time with equivalent authorization/error semantics,
then move artwork persistence. Keep the existing whole-state adapter during the
migration. This is a cross-cutting interface change requiring additional query,
SQLite and recovery coverage; it should not be bundled into a lock-only patch.

## Retention contract to approve before pruning

Keep active workloads, pending/uncertain commands, unresolved faults and referenced
HTTP idempotency receipts. Never turn a previously recorded accepted or rejected
command into an `unknown` result. An arbitrary age/count cutoff is unsafe because
an offline peer may still reconnect and replay that command.

The proposed next stage is a negotiated durable retirement watermark per authority
state identity, acknowledged by both ledgers only after every covered command is
resolved and its workloads are terminal. Define how HTTP retry receipts outlive
that watermark and how old/offline clients fail closed. Archive retired diagnostics
separately from the minimum replay receipt. Migration must preserve service, node,
player and workload identities; restore tests must include older backup pairs.

The trade-off is explicit protocol/migration complexity in exchange for bounded
snapshots and storage. Keeping full receipts indefinitely is the compatible
alternative; it leaves growth unbounded. No history is pruned by the current patch.

## Reviewable acceptance

- Prove stale/replaced generations cannot commit authorized mutations.
- Compare query behavior against the existing adapter, including injected failures.
- Exercise duplicate accepted/rejected requests after reconnect and database reopen.
- Verify Stop and retained saves survive archive/restore and mismatched backups fail closed.
- Measure representative history with the existing `BenchmarkObservationHistory`;
  its legacy freeze and direct wire projection are separate operations, not a
  production throughput or end-to-end streaming latency benchmark.
