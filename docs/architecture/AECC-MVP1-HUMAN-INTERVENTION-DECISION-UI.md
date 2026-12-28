# MVP-1 Human Intervention Decision UI

## Scope

This follow-up adds explicit resolve and dismiss actions to the existing read-only Intervention Center. It uses the existing `POST /api/v1/projects/:projectId/interventions/:interventionId/decision` contract. It does not create Interventions, issue authorization Grants, invoke Providers, or change Task, Goal, or Run state.

## Decision request

- Actions are available only for an Intervention whose current status is `open`.
- The user selects `resolved` or `dismissed` and supplies a non-empty rationale, trimmed to the existing API limit of 4000 characters.
- The request carries the displayed `aggregateVersion` as `expectedVersion` and a client-generated idempotency key. A retry of the same pending intent reuses that key; changing status, rationale, or version requires a new key.
- Controls are disabled while the request is pending. The UI does not optimistically mark a record terminal.
- A successful response is accepted only when its project and Intervention identities match and its status/version match the requested CAS transition. Then the detail and list row are replaced from the returned server record.
- A stale-version conflict is shown and is never silently retried. The user can refresh the project list and inspect the newer version before deciding again.
- Authentication and `intervention:write` authorization remain server responsibilities. Missing production identity configuration, 403, 404, and 503 responses stay visible failures. A test identity remains confined to explicit test fixtures.

## Failure and response fencing

Closing the detail or switching projects invalidates any pending response. Failed, malformed, cross-project, or mismatched responses leave the last confirmed server state unchanged. The user can retry the same decision after a transient failure without creating a second decision because the idempotency key is retained for that exact intent.

## Verification

Use the existing API and repository contracts. UI tests cover resolve/dismiss payloads, required rationale, server-authoritative refresh, stale-version conflict, authorization failure, mismatched successful decision responses, and late completion after a project switch. Repository tests continue to cover API idempotency and authorization. No test fixture is presented as a production identity adapter.
