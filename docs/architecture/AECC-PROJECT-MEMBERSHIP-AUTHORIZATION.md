# Project Membership and Planning API Authorization

## Status

Implemented as an incremental Core/API slice; production host enrollment and product acceptance remain pending. This document does not change AECC-PRB-1.0 or select an account provider, credential vault, or role catalog.

## Boundaries

- Authentication resolves a server-owned `Principal` from a trusted credential adapter. Request fields such as `principalId`, `role`, and permission claims are never inputs to the resolver.
- HumanUser project membership is a separate Core record keyed by project and the complete `(principal kind, principal id, issuer)` identity. Agent/Runtime access remains governed by delegation and runtime bindings, not by this membership adapter.
- Membership records carry an application-defined role, status, and optimistic version. The permission mapping for each role is explicit adapter configuration. An unknown role, absent permission mapping, non-active membership, malformed principal, or invalid project scope denies access.
- Authorization Grants remain a separate, exact-scope mechanism for delegated/resource-specific authority. Membership does not create or widen a Grant.
- `MembershipPlanningIdentity` composes a trusted principal resolver with the membership repository and explicit role-to-permission mapping. The default `createApp()` path remains unconfigured and does not mount Planning APIs.

## Persistence and lifecycle

Migration `0018_project_memberships.sql` adds a project foreign key, principal identity tuple, role, active/suspended/revoked state, version, UTC timestamps, uniqueness constraint, lookup index, and no-delete trigger. Status and role updates use compare-and-swap on the expected version. Revocation immediately removes effective permission on the next authorization read. A revoked row can be deliberately reactivated through a new versioned update; re-registration policy remains a product decision.

Membership rows are retained and versioned, but this slice does not yet append membership lifecycle Domain Events or expose membership administration endpoints. Those are required before claiming a complete production membership lifecycle.

## Request authorization snapshot

The Planning API builds its permission context once per request. Production adapters can implement `authorizeMany` to return the allowed permission set from one SQLite read snapshot; the membership adapter does so using the active membership row and an immutable configured role map. Application services receive only this request-scoped set. A later request observes membership revocation. Legacy/test adapters retain the single-permission fallback and remain opt-in.

## Verification scope

Tests cover project isolation, FK rejection, unique membership, malformed principal rejection, version conflict, suspension/revocation, unknown-role/default denial, scoped Planning API reads, unauthenticated requests, and denial after revocation. Full historical migration, backup, and Core regression tests cover compatibility. macOS Keychain/IPC, trusted enrollment, membership management UX, and formal security acceptance are not claimed by this slice.
