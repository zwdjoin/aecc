# Core Project Store Integration

## Purpose

Make the existing Project management routes and the Planning API read the same persistent Core Projects while preserving the pre-Core JSON registry as import input. This removes the project-ID split before any trusted Planning identity is enabled.

## Storage

Migration `0014_core_project_registry.sql` adds:

- `core_project_registry_settings` for the legacy API's repository string, status-label map, priority-label map, and stable display order.
- `core_legacy_project_imports` as an idempotency marker with source digest, imported count, and timestamp.
- A case-insensitive uniqueness rule for registered repository identities and a unique stable order.

Project identity and name remain in `core_projects`. The source repository is also represented by the existing `core_repositories` and `core_project_repositories` tables. Updating the legacy registry view does not delete older repository links, which may already be referenced by Workspace history.

## Startup import

At startup, Core reads `AECC_DATA_DIR/projects.json` (or the default in-memory Project set when no file exists). It validates every row using the existing Registry contract, then imports Projects, settings, and source-repository links in one immediate SQLite transaction. The source path and SHA-256 are recorded only after all rows succeed. A repeated startup sees the import marker and does not replay stale JSON over later SQLite edits. The legacy JSON bytes are never changed.

Malformed JSON, invalid rows, duplicate repository identities, or conflicts with existing Core records abort bootstrap. SQLite rolls the import transaction back; startup does not listen with a partially imported project set. Existing files remain available for diagnosis and manual recovery.

## API composition

The default Node entry point injects `CoreProjectRegistry` into the existing `/api/projects`, Agent, and Delegation context. Planning's `ProjectRepository` uses the same `core_projects` table, so a Project created or edited through the existing API is visible to Planning by the same ID. Test-created `Registry` instances remain supported through the `ProjectRegistry` interface.

Planning identity remains deny-all. This work does not select or implement a production PrincipalResolver, account model, Grant policy, or macOS credential mechanism. Repository/API unification is a prerequisite for those later capabilities, not an authorization grant.

## Verification

- Preserve custom Project IDs, repository names, label maps, and list order from legacy JSON.
- Leave legacy JSON bytes unchanged.
- Prevent stale legacy files from overwriting later SQLite edits on restart.
- Make Project API writes visible to the Core Planning repository.
- Reject invalid or conflicting imports atomically without losing the input file.
- Keep anonymous and forged test-header requests denied by default.
