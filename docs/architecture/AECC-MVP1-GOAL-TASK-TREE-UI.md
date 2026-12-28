# AECC MVP-1 Goal / Task Tree UI Slice

## Scope

This slice adds a read-only Goal hierarchy and its linked Task references to the existing project Task / Run view. It uses the existing Core `GET /api/v1/projects/:projectId/goal-tree`, Task query, and Run query. It adds no domain model, database migration, identity provider, mutation, or execution behavior.

## View model and relationships

- Goal parent/child nesting comes only from the existing Goal Tree query.
- A Task appears beneath each Goal identified by its `goalLinks`; a Task linked to more than one Goal may appear under each linked Goal.
- Tasks whose Goal links do not resolve in the returned project tree appear in a separate unlinked section.
- GoalDependency remains a separate DAG and is not rendered as parent/child nesting.
- Task status and Run status remain independent. Neither is evidence that a Goal is accepted.

## Scope and asynchronous safety

All three queries use the selected project ID in the API path. The client checks the project ID on every returned Goal, including descendants, and on Task and Run records. A refresh generation prevents an older response from replacing newer data. The API continues to enforce authenticated ProjectContext and `goal:read` / `task:read` / `run:read`; the UI does not supply or infer an identity.

## Failure and empty states

The view shows loading, API error, and confirmed-empty states. A failed request does not become an empty result. A response containing a record from another project is rejected as a scope mismatch. Existing Task and Run details remain read-only.

## Verification plan

Exercise nested Goal rendering, Goal-linked and unlinked Tasks, API failure versus empty results, project-scope rejection, and stale refresh handling. Run the repository check, build, and Playwright E2E suite. This UI slice does not claim production identity integration or formal MVP acceptance.
