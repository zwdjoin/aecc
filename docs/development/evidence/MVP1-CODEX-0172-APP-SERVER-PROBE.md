# Codex CLI 0.172.0-alpha.2 app-server probe

## Scope

Probe the installed Cloud CLI's app-server protocol without user credentials, existing session identifiers, or a model turn. `HOME` and `CODEX_HOME` pointed to a new temporary directory. The probe sent no prompt and requested no tool execution.

## Environment

- Binary: `/opt/codex/bin/codex`
- Version: `codex-cli 0.172.0-alpha.2`
- Runtime: Linux x86_64, Node not involved in this probe
- Transport: app-server stdio JSON-RPC
- Schema: generated with `codex app-server generate-json-schema --out /tmp/aecc-codex-0.172.0-alpha.2-schema --experimental`

## Observed results

| Operation | Result |
| --- | --- |
| `initialize` with experimental API capability | Success; response included userAgent `aecc_readonly_probe/0.172.0-alpha.2`, codexHome and platform fields. |
| `thread/start` with only a temporary CWD | Success; created an idle empty thread in the isolated temporary Codex home. |
| `thread/read` for that temporary thread, `includeTurns: false` | Success; returned the thread metadata and idle status. |
| `thread/list` with empty parameters | Success; returned an empty `data` list and null cursors before the probe thread was started. |
| `thread/turns/list` for the empty probe thread | Rejected with JSON-RPC error `-32600`: thread is not materialized until the first user message. No user message was sent. |

The CLI emitted a warning that it could not create helper aliases under the temporary directory. It did not prevent the app-server protocol requests from succeeding.

## Compatibility conclusion

This verifies initialization and a subset of thread metadata methods on this alpha build. It does not verify real turn events, token-usage events, failure, cancellation, reconnection, or recovery. AECC's existing compatibility gate remains fail-closed for `0.172.0-alpha.2`; the current unit tests that simulate this version are not treated as real-provider evidence. Do not mark this CLI version compatible until the remaining event and lifecycle contracts are exercised against an authorized real session.
