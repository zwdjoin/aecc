# Project Membership Administration API

## Scope

This slice adds read and status administration for existing HumanUser membership records. It does not expose an endpoint that accepts a client-supplied user ID to enroll a new member. Membership provisioning needs an approved account/invitation flow and a trusted enrollment proof; it remains out of scope until that boundary exists.

## Routes and permissions

- `GET /api/v1/projects/:projectId/memberships` requires `membership:read` and an active HumanUser membership under the configured role policy.
- `PATCH /api/v1/projects/:projectId/memberships/:membershipId` requires `membership:manage`. The body contains only `expectedVersion`, `status` (`suspended` or `revoked`), and a reason. Principal, role, project scope, and actor are resolved server-side.
- A missing principal, project membership, role mapping, or permission is denied. Agent and Runtime authorization continues to use the separate delegation/enrollment bindings.

## Audit and concurrency

Membership creation and status transitions write `ProjectMembershipCreated` or `ProjectMembershipStatusChanged` Domain Events in the same SQLite transaction as the membership mutation. Event payloads contain identity references, role/status, version, and the operator-provided reason; credentials are not accepted or recorded. A failed event append rolls back the membership mutation. Status changes use optimistic version checks, and revoked memberships cannot be reactivated by this endpoint.

## Verification boundary

Contract tests cover project and permission denial, authenticated listing, optimistic revocation, immutable event history, and transactional rollback on audit failure. Production startup remains disabled unless the host provides a trusted principal resolver and explicit role policy. macOS Keychain/IPC enrollment and new-member invitation remain unverified.
