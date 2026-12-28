# MVP-1 Human Intervention Design

## Scope and requirement trace

This slice makes human attention and recorded decisions visible in AECC's project workflow, supporting AECC-PRB-1.0 requirements for user intervention, authorization boundaries, and coordinated project execution. It builds on the MVP-1 Task aggregate, Evidence Registry, and Domain Event store. It does not grant credentials, authorize an external action, execute a Run, or change a Task lifecycle automatically.

An Intervention is a project-scoped record that explains why a person is needed, what decision or input is requested, its urgency, related Task, and optional fixed-version Evidence references. Resolution records the human outcome and actor/context as an append-only state transition. Closing an Intervention is not itself an authorization token.

## Aggregate and lifecycle

The Intervention identity owns a monotonically increasing aggregate version and a current status (`open`, `resolved`, or `dismissed`). Creation captures a normalized immutable version containing category, priority, title, description, requested decision, and optional Task/Evidence references. Resolution and dismissal use compare-and-swap against the expected aggregate version; terminal records cannot be reopened. A new Intervention may be created for a later request.

The repository writes the identity/version/status mutation and corresponding Domain Event in one transaction. Event failure rolls back the state change. Idempotency keys make retried create and resolution commands return the original result when the request payload matches; a conflicting reuse is rejected. Project-scoped composite foreign keys prevent cross-project Task and Evidence references. Evidence links identify exact immutable registry versions.

## API and permissions

- Create and list interventions within a trusted project context.
- Read one project-scoped intervention and its history.
- Resolve or dismiss with an expected version and idempotency key.
- Use separate `intervention:read` and `intervention:write` permissions.

The API returns conflict for stale versions and invalid lifecycle transitions, and hides cross-project identifiers as not found. No route accepts an authority grant or secret.

## Migration and verification

Migration `0009_human_interventions.sql` will add an identity table, immutable content versions, exact Evidence-version links, idempotency receipts, and append-only lifecycle history. Composite constraints enforce project consistency; CHECK constraints validate status, category, priority, version, and UTC timestamps. Migration rollback is handled by the existing migration runner and must be exercised against a temporary database.

Tests will cover migration and rollback, constraints and foreign keys, same-project references, immutable versions, idempotent retries and conflicts, transaction rollback on event failure, compare-and-swap concurrency, history ordering, and authorized API behavior. Existing Task, Evidence, Acceptance, Domain Event, migration, and backup/restore suites remain in regression scope because the migration and API share Core persistence paths.

## Open implementation details

Use existing project identity and trusted principal contracts. Keep event payloads schema-versioned and free of secrets. At the time this backend slice was designed, UI work was deferred until a production identity adapter and product surface were available; the injectable API was the first complete, testable boundary. The later read-only UI slice in `AECC-MVP1-HUMAN-INTERVENTION-UI.md` uses only the existing server-authorized read API. Create, resolve, dismiss, and grant actions remain deferred until a trusted production identity adapter is available.
