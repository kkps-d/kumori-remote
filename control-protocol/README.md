# Control protocol

Platform-independent Go types, strict JSON codecs and fixtures for
[node management v1](../docs/configurations/B/node-protocol.md). Import
`github.com/kkps-d/kumori-remote/control-protocol` as `protocol`.
`Decode` returns a validated message pointer; `Encode` validates outgoing messages
against the same rules. Display ranges on incoming Play remain admission policy,
so the node can durably return `invalidDisplay`.

Codecs validate individual frames and projection items. Connection authentication,
fencing, ordered delivery and atomic snapshot assembly belong to the peers.
Snapshot receivers must still enforce total size, page ordering, counts, unique
identities and acknowledgement rules before applying state. Unknown non-command
fields are ignored; command members and duplicate JSON keys are strict.

Keep this module beside `node-agent` when building from a checkout: node-agent
uses a local Go module replacement. No network transport or platform dependency
is included here.

```sh
go test -race ./...
go vet ./...
go build ./...
```
