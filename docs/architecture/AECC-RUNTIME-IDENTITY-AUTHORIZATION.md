# Runtime Identity and Authorization Architecture

> Status: Proposed architecture for review. This document does not select a production authentication provider or account system and does not enable production identity in the default API path.
> Baseline: AECC-PRB-1.0 (frozen); Core Domain Model and MVP-1 injectable API contract.

### Implementation note (2026-12-29)

The provider-neutral Local HumanUser credential adapter now has a Core persistence and resolver slice in `server/local-identity.ts`. It accepts enrollment and credential retrieval only through an injected trusted host identity provider, stores only a SHA-256 digest of a high-entropy credential in Core, and delegates secret storage to an injected host credential vault. Revocation is authorized by resolving the caller's current credential; expiration and revocation are checked during each resolution. This does not implement the host identity provider, secure-vault implementation, Local IPC handshake, project membership, AuthorizationPolicy, Grant model, or default production route wiring. The default app remains unconfigured and fail-closed; these Cloud tests are adapter tests, not macOS or production authentication acceptance.

The Agent identity slice now persists a project-scoped binding to a LocalRuntime, an immutable exact permission ceiling, delegator identity, expiry and revocation. Creation requires a credential-verifying delegation policy; Agent resolution rechecks the trusted Runtime, current parent delegation and current binding. The default policy and Runtime resolver deny. This does not define a role matrix, production project-membership provider, Agent transport credential or production API route.

A provider-neutral LocalRuntime identity adapter now supports enrollment, credential resolution, expiration and revocation. It stores only credential and process-binding digests and requires a trusted HumanUser enrollment provider, host process attestor and secure credential vault. No host implementation or default production route is configured; the process attestor is the future Local IPC boundary, and this Cloud work is not macOS acceptance. Runtime identity does not imply Project membership or permissions.

The next Cloud slice adds project-scoped Grant persistence, exact resource scopes, expiry/revocation, idempotent commands, and immutable Domain Event audit. It is persistence and lifecycle support only: no role/action matrix, high-risk action catalog, Grant approval flow, or production AuthorizationPolicy is selected or wired. Grant records therefore do not independently authorize an API operation.

## 1. Purpose and boundary

AECC needs to distinguish the person or agent making a request from the runtime that carries it, the project being accessed, and the local workspace that may be changed. Authentication establishes a trusted principal. Authorization decides whether that principal may perform a specific action on a resource in a project. Neither a request field nor a provider session identifier is an authorization grant.

This architecture defines the identity vocabulary, trust boundaries, server contract, and security verification plan for Local and future Remote Runtime use. It does not choose an identity vendor, account lifecycle, credential store, enrollment UX, or production authentication protocol. Those choices remain open. Until a reviewed resolver and policy implementation are supplied, planning APIs stay unmounted by default and test identity adapters remain test-only.

## 2. Identity model

### 2.1 Principal

`Principal` is AECC's stable, provider-neutral identity for an actor. A principal has an immutable AECC identifier, a kind, an issuer or trust domain, lifecycle state, and optional external subject reference. External identifiers are namespaced by issuer and never used as globally unique IDs by themselves.

Principal kinds are distinct:

| Kind | Represents | Trust establishment |
|---|---|---|
| `HumanUser` | A person using desktop, web, or mobile clients | Trusted authentication resolver maps verified credentials to an AECC principal |
| `LocalRuntime` | A specific local AECC execution service | Local host/IPC handshake and runtime registration; not inferred from a browser header |
| `RemoteRuntime` | An enrolled remote execution node | Server-verified enrollment credential, node status, and revocation check |
| `Agent` | A specific provider-backed execution actor | Created/bound by trusted AECC service from an authenticated runtime/provider observation; an Agent cannot self-assert its permissions |
| `Service` | A narrowly scoped AECC service identity, if later required | Explicit server-side registration and limited policy |

The Domain layer owns principal identifiers and kinds, not credential formats, OAuth claims, OS APIs, or vendor SDK types. Deactivation or revocation prevents new operations; ongoing Run cancellation or reconciliation is a separate lifecycle decision recorded against that Run.

### 2.2 Relationships and scope

- `ProjectMembership` binds an authorized `HumanUser` to a Project with a project-scoped role, lifecycle, source, and version. The exact human account system is intentionally unresolved.
- `AgentBinding` binds an `Agent` to a Project and an authorized Local/Remote Runtime through a server-verified registration. It includes an explicit permission ceiling and status. Agent identity does not imply membership or role.
- `RuntimeEnrollment` binds a runtime principal to a runtime node, enrollment state, credential reference, capability snapshot, and revocation state. Secrets remain in an appropriate host credential store, not in Domain records or API payloads.
- `Session` is an opaque provider session reference, scoped by provider, agent, runtime, and project associations. A Session identifies execution continuity; it is not proof of a human identity, project membership, or permission.
- `WorkspaceOwnership` associates a Workspace with a Project, Runtime, and authorized owner/lease. Ownership is server-recorded. A path, branch, Git remote, or client-supplied workspace ID alone does not establish ownership.

Relationships are versioned or time-bounded when they affect authorization. Removing a membership, revoking runtime enrollment, disabling an Agent binding, or ending a workspace lease must take effect on the next protected operation. Historical events retain the principal and policy version that authorized the recorded action.

### 2.3 Roles and permissions

Role names are project-scoped policy inputs, not portable credentials. Candidate human roles are `Owner`, `Maintainer`, `Operator`, `Reviewer`, and `Observer`; this is a design vocabulary, not a final account-system decision. Policies map roles to explicit actions, for example `project.read`, `task.read`, `task.write`, `run.prepare`, `run.start`, `run.cancel`, `workspace.read`, and `workspace.write`.

Agent permissions are represented as explicit grants or a constrained binding, not a human role. The effective permissions for an Agent or Runtime are the intersection of:

1. Project policy for the initiating human or service, where delegation is involved.
2. The Agent binding's project scope and permission ceiling.
3. The Runtime enrollment's allowed capabilities and state.
4. The Workspace ownership, lease, and operation constraints.
5. Any task/run-specific approval or grant, including expiry and revocation.

No child identity can expand a parent authorization. Missing policy, missing relationship, stale state, unsupported action, or policy evaluation error means deny.

## 3. Authentication and authorization flow

```text
Client credential / local IPC proof
        │
        ▼
Trusted Authentication Resolver ── verifies credential and returns Principal
        │
        ▼
Request Context Builder ── validates project and resource identifiers
        │
        ▼
Authorization Policy ── action + resource + project + purpose + current state
        │ allow only
        ▼
Application Service ── receives immutable AuthorizationContext
        │
        ▼
Repository / Domain command ── enforces ownership and lifecycle invariants
```

Authentication must not silently authorize. Authorization must not accept a caller-provided principal, role, permission, membership, runtime identity, or project ownership as trusted. The API route's project identifier is an untrusted selector; the server resolves it and checks access before returning scoped data. Scoped resources are rechecked against that project, and cross-project resources should return a non-disclosing `404` where resource existence itself is sensitive.

The `AuthorizationContext` passed to an application service is server-created and immutable for the request. It contains:

| Field | Meaning |
|---|---|
| `principalId`, `principalKind`, `issuer` | Authenticated initiating actor and trust domain |
| `projectId` | Project resolved and authorized by the server |
| `permissions` | Actions evaluated for this request; no client-supplied values |
| `purpose` | Task/Run or explicit operation purpose when required by policy |
| `runtimeId`, `agentId`, `sessionRef`, `workspaceId` | Optional server-resolved execution context |
| `delegationChain` | Verified parent actor/grant links, when acting through an Agent |
| `fencing` | Server-issued expected version vector: `policyEpoch`, `membershipVersion`, `agentBindingVersion`, `runtimeEnrollmentGeneration`, `grantVersion`, and `workspaceLeaseGeneration` when applicable; absent entries are explicitly `not-applicable`, not caller-filled |
| `requestId`, `issuedAt`, `expiresAt` | Audit correlation and bounded context lifetime |

Permission checks are repeated at the command boundary for mutating operations and at dispatch time for external side effects. A context is not a reusable bearer token. A stale/revoked membership, binding, enrollment, grant, lease, or policy version invalidates a new operation.

### Authorization fencing and concurrent revocation

A read-then-write permission check is not sufficient when revocation can race a mutation. For AECC-owned writes, the command transaction must compare the current membership/binding/grant/policy/lease versions and persist the domain change, authorization audit, and any Outbox dispatch intent atomically. Revocation updates use the same transactional version/CAS boundary. If revocation commits first, the command's stale expected version fails and no domain change or dispatch intent is written. If the command transaction commits first, that operation is considered authorized at its commit point; later revocation blocks subsequent commands and triggers the explicit cancel/reconcile policy for already accepted work.

The API must pass the resolver/policy decision's server-issued version vector into the Application command as expected fencing data. The command cannot reconstruct it from body/query/header values. The AECC Core transaction compares every applicable component (policy epoch, ProjectMembership, AgentBinding, RuntimeEnrollment, Grant, WorkspaceLease, and relevant Run/Task generation) against the current locally authoritative row before writing. The applicable set is derived from server-resolved relationships; omitted caller fields cannot turn a required check into `not-applicable`.

The atomic guarantee is limited to authorization state whose authoritative command/revocation writes share the AECC Core transactional store. If a future identity or policy provider remains externally authoritative, AECC cannot atomically CAS against that provider's concurrent revocation. Its adapter must provide a verifiable, bounded-lifetime assertion and a local materialized authorization epoch; remote introspection failures or expired assertions fail closed. External revocation takes effect in AECC when the revocation is synchronously observed and committed locally or when the assertion expires. Any stronger immediate-revocation promise requires a selected protocol with an explicit synchronization/fencing contract and remains unclaimed here.

External effects cannot be made atomic with SQLite by a second check alone. Dispatch must consume an immutable, single-use authorization permit/Outbox command bound to principal, project, action, purpose, Run, policy epoch, and idempotency key. The adapter must reject replay or mismatched purpose and record `OutcomeUnknown` when acceptance cannot be established. A remote adapter that supports fencing must also reject a lower/stale Runtime or Workspace generation. Revoking a grant after the dispatch intent commits does not silently pretend the external action was prevented; stopping already accepted work is a separate cancellation request and reconciliation flow.

## 4. Local and Remote Runtime trust

### Local Desktop / Local Runtime

The desktop client and the local execution service are separate principals. A local IPC connection can establish that a request originates from the expected local service/process boundary, but it does not by itself prove which human is using AECC. The resolver must use a reviewed host-backed mechanism and bind the resulting human principal to the local session. Loopback networking without an authenticated handshake is not sufficient. Keychain integration and concrete IPC credential choices remain unselected pending the macOS implementation and security review.

### Remote Runtime

A Remote Runtime must be enrolled by a trusted control-plane operation, have a server-side node identity, and present a revocable credential or equivalent authenticated channel. The server resolves the runtime principal independently of Agent-supplied metadata. Runtime observations are accepted only for the enrolled node and preserve source/time/version. An unknown, revoked, expired, or mismatched node cannot start or mutate a Run.

### Web and Mobile clients

Future clients authenticate as `HumanUser` principals using a resolver contract. Domain and application policy do not depend on a specific identity vendor or transport. Client origin, UI visibility, or possession of a Session ID is never a substitute for server-side authentication and authorization.

## 5. API integration contract

The HTTP adapter depends on two explicit ports:

```ts
interface PrincipalResolver {
  resolve(request: Request): Promise<AuthenticatedPrincipal | null>;
}

interface AuthorizationPolicy {
  authorize(input: {
    principal: AuthenticatedPrincipal;
    projectId: string;
    action: PlanningPermission;
    resource?: { type: string; id: string };
    purpose?: { taskId?: string; runId?: string };
  }): Promise<AuthorizationDecision>;
}

interface AuthorizationDecision {
  allowed: boolean;
  policyEpoch: number;
  fencing: {
    membershipVersion?: number;
    agentBindingVersion?: number;
    runtimeEnrollmentGeneration?: number;
    grantVersion?: number;
    workspaceLeaseGeneration?: number;
  };
  assertionExpiresAt: string;
  reasonCode: string;
}
```

`AuthenticatedPrincipal` is emitted only by the resolver. `AuthorizationDecision` includes allow/deny, a server-issued policy epoch and applicable fencing versions, assertion expiry, and a non-secret reason code suitable for audit; it must not return raw credentials or claims. The route validates freshness and constructs an `AuthorizationContext`; the command receives the expected fencing vector and compares it against current AECC-owned state in its write transaction. Body, query, and arbitrary headers cannot overwrite context fields. If a required version cannot be obtained or checked, the operation is denied.

For `Task API`, `Run API`, `Project Context`, and `Workspace Context`:

1. Resolve principal from the authenticated channel.
2. Validate and resolve project identity server-side.
3. Check action permission for the requested project and resource.
4. Confirm Task, Run, Workspace, Session, and Agent relationships belong to that project and match the authorized context.
5. For Run dispatch/cancel and Workspace writes, re-check current membership, grant, runtime state, and lease immediately before the side effect.
6. Write an audit/domain event with principal, policy version, project, resource, purpose, and correlation IDs, while excluding secrets and raw credentials.

Unauthenticated responses are `401`; authenticated but unauthorized responses are `403`; missing or cross-project scoped resources may return `404`. Policy and resolver errors fail closed with bounded diagnostic codes. The default production `createApp()` path must not mount a planning API unless a trusted resolver and policy are explicitly configured. Test adapters must live in test fixtures and be unavailable from production defaults.

## 6. Required security invariants

1. Authentication and authorization are separate decisions.
2. Principal kind and ID come from a trusted resolver, never caller assertions.
3. Agents cannot assign themselves project membership, roles, grants, or permission ceilings.
4. Every request resolves Project scope on the server; all referenced resources are checked within it.
5. Default deny applies to missing, stale, malformed, unavailable, or contradictory identity/policy evidence.
6. Local and Remote Runtime identities are distinct from HumanUser and Agent identities.
7. Session IDs, provider metadata, Workspace paths, Git refs, and client project IDs do not grant access.
8. Revocation, expiry, stale policy, and stale lease prevent new protected operations.
9. Authorization for external side effects is linearized by a transactional, single-use dispatch intent; it cannot be replayed across a different Run/purpose. Runtime/Workspace fencing generations are checked at the execution boundary where supported.
10. Audit records preserve the decision context without storing authentication secrets.

## 7. Security verification plan

Tests must use real API routing and application services with explicit test-only resolver/policy adapters. They validate the adapter boundary and do not count as production authentication validation.

| Area | Required cases |
|---|---|
| Authentication boundary | Missing/invalid credential returns 401; resolver error fails closed; forged body/query/header principal, role, permission, or membership is ignored |
| Project isolation | A principal with access to Project A cannot read or mutate Project B Task/Run/Workspace; forged project ID and cross-project nested IDs are denied without leaking existence |
| Agent authority | Agent cannot create its own binding, raise its ceiling, claim a human role, change project scope, or bypass a revoked parent grant |
| Runtime identity | Unknown, wrong-project, revoked, expired, or mismatched Local/Remote Runtime is denied; a valid Runtime cannot impersonate HumanUser |
| Session binding | Guessed/replayed Session ID from another provider, Agent, Runtime, project, or Run cannot be linked or used for control |
| Membership and roles | Missing membership, unsupported role, stale version, revoked membership, and policy lookup failure all deny; role grants are project-scoped |
| Workspace ownership | Wrong project/runtime owner, expired/replaced lease, path alias, stale generation, or unregistered Worktree denies writes; read access is separately evaluated |
| Run operations | Start/cancel/reconcile requires the correct Task/Run/project context; replayed idempotency key cannot cross purpose or principal; authorization failure does not create a successful Run event |
| Revocation race | Revoke membership/grant/Runtime or expire lease between prepare and dispatch; dispatch recheck blocks side effect and records a denial/intervention |
| Atomic authorization fencing | Race a membership/grant/policy/lease revocation transaction against a protected mutation and Outbox insertion; exactly one order wins, stale versions cannot write, and no unrecorded external side effect is dispatched |
| Accepted-before-revocation | Commit a valid single-use dispatch intent, then revoke before adapter delivery; preserve the committed authorization fact, prevent replay, and exercise explicit cancellation/reconciliation without reporting that revocation retroactively prevented the operation |
| External authority freshness | Expired assertion, stale materialized epoch, failed introspection/sync, and unsupported external CAS fail closed; tests assert the documented revocation freshness bound and never claim cross-database atomicity |
| Audit and privacy | Audit captures principal/resource/policy version/correlation; credentials, tokens, provider prompt content, and raw claims are absent |
| Production wiring | Default app has no test resolver and remains fail-closed; production startup rejects missing resolver/policy when protected routes are enabled |

When a production resolver is selected, add adapter-specific credential validation, expiry, rotation, key compromise, logout/revocation, and platform IPC tests. Those tests cannot be replaced by the injected test adapter suite.

## 8. Migration sequence

1. Keep existing injectable planning API and test fixtures isolated; no implicit default identity.
2. Add provider-neutral Principal and AuthorizationContext domain types and policy port only after architecture review.
3. Implement project membership, Agent binding, Runtime enrollment, and Workspace ownership persistence with migrations and audit events.
4. Add a trusted Local Runtime resolver for the chosen macOS host integration; verify IPC and credential storage separately.
5. Integrate Task/Run/Workspace API operations with operation-specific policies, version-CAS authorization fencing, and single-use dispatch permits.
6. Add Remote Runtime and web/mobile resolver adapters only under separately approved deployment/account decisions.

No production identity provider, account lifecycle, role matrix, remote enrollment protocol, or cross-device trust model is selected by this proposal.

## 9. Open decisions

- Which human account model is appropriate for the shipped Local Desktop product, including whether the first release uses only the host OS user or a distinct AECC account.
- What macOS IPC handshake and credential storage mechanism meets the frozen Local Runtime security requirements.
- Whether ProjectMembership is persisted for a single-user local installation or represented by a host trust binding until multi-user support is authorized.
- Which operations require explicit human grants versus project role permissions, and how approval is presented in the UX.
- How Remote Runtime enrollment, recovery, rotation, and revocation should work if/when remote execution enters scope.

These decisions are not blockers for documenting the provider-neutral contract, but they block production authentication and authorization rollout.
