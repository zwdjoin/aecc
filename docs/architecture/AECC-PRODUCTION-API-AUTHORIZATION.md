# AECC Production API Authorization

## Status

This document records the current Cloud implementation slice. It does not establish formal product acceptance. The production trusted host identity provider and first Project Owner provisioning flow are not implemented; without an injected trusted identity adapter, protected API requests fail closed.

## Request decision

The root application API uses `AppAuthorizationIdentity`, which combines the existing Planning principal resolver and authorization contract. A request must resolve to a valid authenticated principal. Project-scoped operations are evaluated through `authorizeMany(principal, projectId, permissions)` and carry the result in request-local state for that request. Project and Agent lists use one `authorizeProjects` batch call, so one database snapshot determines the full returned project set. Repository changes request both project write and repository-binding permission in one decision.

The `MembershipPlanningIdentity` adapter resolves the principal using a configured trusted credential resolver. Every permission, including reads, requires active membership, configured role permission, and an exact active project-scoped Grant. Membership and Grant reads run inside one CoreDatabase read snapshot. Multi-project list decisions use one snapshot for the full project set. A missing identity adapter, batch decision method, membership, role permission, or exact Grant denies access.

## Root API inventory

`APP_AUTHORIZATION_ROUTES` declares method, path, scope, required decision kind, and permission for each non-Planning API route. Project routes require membership plus an exact Grant; the system-scoped creation route is gated by the system policy and currently cannot complete owner provisioning:

| Route group | Scope | Required decisions |
| --- | --- | --- |
| Project list | Each project | `project:read` |
| Project creation | System | `project:create` plus a trusted owner bootstrap, currently unavailable |
| Project update | Path project | `project:write`; repository changes also require `project:repository:bind` |
| Workspace status, MAEF recovery/tasks, project snapshot | Path project | Workspace, MAEF, or project read permission |
| Agent list/create/update | Bound projects | Agent read/create/write; new bindings additionally require `agent:delegate` |
| Delegation list/preview/confirm | Project | Delegation read/create/execute |
| Resource list | Explicit query project | `resource:read` |

The route coverage test compares the manifest with registered root API handlers and verifies that every Planning router declaration uses the permission wrapper. New route additions must update the inventory and add authorization coverage tests.

## Failure behavior and boundaries

- No configured identity adapter or unresolved principal: HTTP 401.
- Resolved principal without a project decision: HTTP 403.
- Unknown project or resource: HTTP 404 where the route can establish nonexistence without exposing another project.
- No trusted system-level first-owner bootstrap: project creation returns HTTP 501, even if a system authorization adapter allows the action.
- Loopback, Host, and Origin checks remain request-origin protections. They do not authenticate a user and do not replace membership or Grant checks.
- Test identity adapters are defined under test sources and are never imported by production startup.

## Current limitations

The Cloud implementation can exercise the authorization contracts and fail-closed application paths, but it does not provide a production local HumanUser credential issuer, secure credential vault, host IPC identity, first-owner initialization, or macOS Keychain integration. Those platform and provisioning capabilities require their own implementation and verification before this API slice can be called a complete usable identity flow.
