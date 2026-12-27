# AECC MVP-1 Evidence Registry Design

## Scope and authority

This slice registers Artifact References and versioned Evidence records, then
supports project-scoped lookup and explicit verification history. Git, GitHub,
CI, test systems, and MAEF remain authoritative for their underlying facts.
AECC records references and claims; it does not copy MAEF's single-task
engineering workflow or infer acceptance from a path, URL, or supplied hash.

Evidence creation always starts as `unverified`. Registration means only that
AECC recorded a claim and its references. It does not mean the artifact was
read, its bytes were checked, or the claim is sufficient for acceptance.

## Domain records

### Artifact Reference

An immutable project-owned reference contains:

- Artifact ID, project ID, source kind, and locator kind/value.
- Optional media type and bounded human-readable content summary.
- Optional claimed SHA-256 digest. A submitted digest is metadata until an
  explicit verifier checks the bytes or attests to the external source.
- Optional production time, required observation/registration times, and
  source identity/version metadata.

Registering a reference never reads an arbitrary local path or fetches an
external URL. URL locators must use HTTP(S) and reject URL user information,
fragments, and credential-shaped query parameter names so registered links do
not persist obvious embedded secrets. A changed artifact or digest creates a
new reference.

Artifact read observations are separate append-only records with observer,
method, time, and outcome (`read`, `unavailable`, `hash_matched`, or
`hash_mismatched`). Queries expose both `everRead` and `latestObservation`.
`everRead` is true if any observation reports `read`, `hash_matched`, or
`hash_mismatched`; `unavailable` never implies a read and cannot erase an
earlier read. With no observations, `latestObservation` is null and the
derived state is `not_read`. A `read` outcome records an explicit attestation
and does not mean the bytes were independently verified; hash outcomes require
a trusted adapter or verifier to have compared actual bytes. The observation
history is queryable and never overwrites an earlier result.

### Evidence

Evidence is a versioned claim with a verification state:
`unverified`, `verified`, `rejected`, `disputed`, or `expired`. Each immutable
version stores claim text, the state, observed/recorded times, optional verifier
principal, verification method and result, and its subject/artifact links.
Each version also has at least one typed Evidence Source reference (for
example a Git commit, CI run, MAEF record, test report, or human observation),
even when no Artifact Reference is available. Status changes append a version
and a Domain Event in one transaction. Source, subject, and artifact link sets
are sorted by their typed fields before persistence and hashing, so request
array order does not change the content digest.

`verified` and `rejected` require an explicit authorized verification command
with a trusted server principal, nonempty method, and result. Verification
records an attestation; it does not imply that every linked subject is accepted
or that the evidence is sufficient for an Acceptance Criteria.

Allowed transitions are `unverified` to any terminal/review state;
`verified` or `rejected` to `disputed` or `expired`; and `disputed` to
`verified`, `rejected`, or `expired`. `expired` is terminal. Each transition
uses optimistic aggregate versioning. All non-`unverified` versions retain the
verifier, method, and result.

### Typed links

Subject links are project-scoped references with a bounded type, ID, optional
version, and relation. Supported initial types are Goal, GoalVersion,
RequirementReference, RequirementSnapshot, Task, GitCommit, PullRequest,
CiRun, TestReport, and MaefRecord. Links to external objects remain references,
not foreign keys. Links to local IDs are still checked against the owning
project when the target type is one of the implemented Core aggregates.

Artifact links are versioned with the Evidence snapshot. Artifacts can support
multiple Evidence records; an Evidence record can cite multiple Artifacts.

## Persistence and transaction rules

Migration `0006_evidence_registry.sql` adds immutable Artifact Reference rows,
append-only Artifact Observation rows, current Evidence aggregates, immutable
Evidence versions, and versioned typed source/subject/artifact link tables.
Project and local Core ownership use foreign keys
where the schema has a stable target; external references use typed IDs and
project scoping. CHECK constraints enforce allowed kinds/states, JSON shape,
nonempty bounded text, canonical UTC timestamps, and SHA-256 syntax.

Every successful evidence command writes its state/version and Domain Event in
one Core SQLite transaction. Failed event insertion rolls back the business
change. Stale versions, rejected validation, and idempotent retries produce no
success event. History is append-only; correction is a new version.

## API and authorization

The injectable planning API uses trusted request context and project-level
`evidence:read`, `evidence:write`, and `evidence:verify` permissions. Actor IDs
never come from request bodies. Queries are project-scoped and paginated.
No default production identity adapter is invented here.

Initial operations are register Artifact Reference, record an Artifact
Observation, create Evidence, verify or reject Evidence, and list/get Evidence
with source, version, and link history. No API reports that Evidence is
sufficient for acceptance; Acceptance Engine owns that decision in a later
phase.

## Validation plan

- Migration from populated Core databases, constraints, rollback, backup and
  restore with artifacts/evidence/links intact.
- Atomic event/state writes, immutable historical versions, stale optimistic
  updates, and concurrent verification races.
- Project isolation across every query and link type.
- Invalid timestamps, hashes, JSON, identifiers, states and oversized values.
- Confirm registration does not claim read/verified/sufficient and a locator or
  claimed digest alone cannot create a verified status.
- Confirm `not_read` is derived before the first Artifact Observation and all
  subsequent read/hash outcomes remain available as immutable history;
  unavailable observations do not erase an earlier successful read.
- Confirm link-order-independent content hashes and reject URL locators with
  embedded credentials, credential-shaped query names, or fragments.
- API authorization, request-context actor projection, filters and pagination.

## Explicitly deferred

- Storing or mirroring artifact bytes, reading arbitrary paths, fetching URLs,
  trust policy engines, automatic source adapters, and cryptographic signatures.
- Acceptance Criteria evaluation, product acceptance decisions, UI, and
  changes to Requirement lifecycle semantics.
- MAEF task/evidence ownership, MAEF status projection as AECC truth, and
  completion inference from external references.
