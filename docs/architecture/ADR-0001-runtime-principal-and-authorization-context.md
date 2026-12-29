# ADR-0001: Provider-neutral Runtime Principal and Authorization Context

- Status: Proposed
- Date: 2026-12-28
- Decision owners: AECC product/architecture review
- Requirement baseline: AECC-PRB-1.0 (frozen)

## Context

AECC separates Projects, Tasks, Runs, Providers, Sessions, Runtime nodes, and Workspaces. Existing planning APIs accept an injected identity adapter for tests. The default Node entry point mounts the API with a deny-all adapter: no caller can resolve a principal or pass authorization until a trusted production adapter is configured. Production authentication and account choices are not yet approved. Local Desktop must support an authenticated local execution path, while future Remote Runtime and Web/Mobile clients remain possible.

Using provider sessions or client-supplied project/role fields as identity would combine authentication and authorization, permit scope spoofing, and make the Domain depend on a specific credential vendor. Making the test adapter a default would also expose untrusted identities to production paths.

## Decision proposal

1. Model a stable, vendor-neutral `Principal` with distinct `HumanUser`, `LocalRuntime`, `RemoteRuntime`, `Agent`, and narrowly scoped `Service` kinds.
2. Make authentication a trusted resolver concern and authorization a separate server-side policy decision.
3. Build an immutable `AuthorizationContext` after resolving the principal, project, resource relationships, permissions, purpose, and policy versions.
4. Resolve Project scope server-side for every protected request and apply default-deny behavior to missing or stale evidence.
5. Establish Agent and Runtime identities only through trusted server-side registration/enrollment; an Agent cannot self-assign permissions or project membership.
6. Keep Session identity opaque and scoped; Session IDs do not authenticate or authorize.
7. Require Task, Run, and Workspace mutations to validate ownership and current grants/leases. Pass a server-issued expected fencing vector (policy epoch, membership version, Agent binding version, Runtime enrollment generation, Grant version, Workspace lease generation as applicable) to the command. Linearize mutation and dispatch-intent creation with version-CAS against AECC-owned authorization state in the same transaction as local revocation; consume a single-use, purpose-bound permit for external dispatch. A revocation after the permit commit blocks future commands and invokes explicit cancellation/reconciliation for already accepted work.
8. Keep production API operations unavailable unless an explicitly configured trusted resolver and policy are present. The default entry point may mount routes only with a deny-all adapter; keep test adapters test-only.
9. Do not select a production authentication vendor, account lifecycle, macOS IPC credential mechanism, or Remote Runtime enrollment protocol in this ADR.
10. Do not claim atomic or immediate revocation against an external identity/policy authority. Require a bounded-lifetime, verifiable assertion and locally materialized authorization epoch; external refresh/introspection failure or expiry denies access. A stronger guarantee needs a separately selected synchronization/fencing protocol.

## Consequences

### Positive

- Domain/Application remain independent of credential vendors and client transport.
- Human, Agent, Runtime, Session, and Workspace identities cannot be silently conflated.
- Project containment, revocation, policy versioning, and dispatch-time checks become explicit testable contracts.
- Existing injectable API tests remain useful without implying production authentication is complete.

### Costs and limitations

- Production Task/Run API and UI integration remains fail-closed until a trusted resolver and policy adapter are implemented.
- Membership, Agent binding, Runtime enrollment, and Workspace ownership need deliberate persistence and migration work.
- Role names and exact grants are proposals until product decisions define the first release account model and approval UX.
- Security review must cover the selected Local IPC and credential storage mechanisms on macOS.
- Authorization revocation and protected mutation races require transaction/CAS tests. The CAS guarantee applies to AECC-owned state in the same Core store; external authorities require bounded assertions and an explicit freshness bound. External dispatch cannot be made atomic with SQLite and must use an immutable permit plus explicit reconciliation semantics.

## Alternatives considered

### Reuse Provider Session IDs as user identity

Rejected. A Provider Session belongs to execution continuity and may be absent, reused, or created by an Agent. It does not prove who is using AECC or what Project access they have.

### Accept `principalId`, role, or permission from request fields

Rejected. Client-controlled identity and permission claims are forgeable and cannot establish Project membership or Runtime ownership.

### Bind the Domain to one authentication vendor now

Deferred. The first production account model and Local Desktop trust boundary are unresolved. Vendor-specific claims and protocols belong in adapters, after a user/product decision.

### Make the existing test resolver the production default

Rejected. Test identities are not trusted credentials and must not be reachable through normal startup.

## Verification required before acceptance

- Review and approve the identity/account decisions listed in `AECC-RUNTIME-IDENTITY-AUTHORIZATION.md`.
- Implement and independently review PrincipalResolver and AuthorizationPolicy adapters.
- Pass the security test matrix in that architecture document, including default production wiring and cross-project denial.
- Verify local IPC and credential handling on macOS before claiming Local Desktop authentication.
- Verify Remote Runtime enrollment separately before enabling any remote execution path.

## Status

Proposed architecture only. No production provider has been selected and no authentication or product acceptance is claimed.
