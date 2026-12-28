# AECC MVP-1 Human Intervention Center UI

## Scope

This slice adds a project-scoped read-only queue and detail view for the existing Human Intervention API. It supports the existing MVP-FR-021 request to show pending decisions, authorization needs, risks, blockers, Evidence references, and recorded outcomes. It adds no new domain object, migration, production identity adapter, decision action, or authorization grant.

## Data and trust boundary

- Use only `GET /api/v1/projects/:projectId/interventions` with the selected project ID and server-side `ProjectContext` authorization.
- Display the current immutable content version, status/version, category, priority, requested decision, Task link, fixed-version Evidence references, and append-only decision history.
- Validate the project ID on every returned Intervention. Ignore stale asynchronous refresh completions.
- A failed read stays an error; only a successful empty response renders the empty state.
- The UI has no create, resolve, dismiss, or grant action. The server remains responsible for trusted principal resolution and `intervention:read` authorization. A test fixture is confined to E2E route interception and is never mounted in production startup.

## Verification

Exercise project scope, list and detail content, fixed Evidence version display, decision history, stale refresh ordering, error versus empty state, and rejection of cross-project responses. Use the existing Core/SQLite/API regression suite and Playwright UI tests. This does not claim a real production identity-provider integration or successful reads in a deployment without a trusted identity adapter.
