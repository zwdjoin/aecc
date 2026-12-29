# Provider Capability Snapshot

This slice exposes the current Codex integration capability matrix from `GET /api/agents`. Each snapshot is scoped to one transport and exact observed protocol version. It does not claim provider-wide compatibility or formal MVP acceptance.

The UI distinguishes four states:

- `supported`: the AECC integration behavior has evidence for this transport and version.
- `unsupported`: the current AECC adapter does not implement the operation.
- `not_configured`: the transport has no runtime configuration.
- `unknown`: configuration or version exists, but evidence does not establish support.

App Server observation and CLI JSON execution are separate snapshots. The 0.166.0 App Server adapter only observes approved Session metadata, status, and Turn events. The 0.166.0 CLI JSON path has evidence for confirmed ephemeral execution, event projection, and real cumulative token usage, but not attaching, a user cancel endpoint, complete Run result content, reconciliation, or resume.

For `0.172.0-alpha.2`, only an App Server protocol probe (initialize and thread metadata methods) is marked supported. Starting a real Turn, events, cancellation, result, reconciliation, resume, and token usage remain unknown. The protocol probe did not send a prompt. A later Cloud model-turn attempt failed because the installed CLI credential could not be refreshed; this is not compatibility evidence.

Unknown or unconfigured capabilities must never be promoted to supported based on Mock tests. Updating this snapshot requires evidence for the exact transport/version operation and a new test of the API projection. Provider compatibility, production identity, and formal MVP-G0 acceptance remain separate gates.
