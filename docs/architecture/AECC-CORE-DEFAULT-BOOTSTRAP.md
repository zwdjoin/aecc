# Default Core Bootstrap

## Scope

The Node server entry point opens the Core SQLite database, applies the repository's existing migrations, and composes the existing Project, Planning, Evidence, Acceptance, Human Intervention, and Run repositories before listening. `AECC_CORE_DATABASE_PATH` can select the database file; otherwise Core uses `AECC_DATA_DIR/core.sqlite` (with `.data` as the existing data-directory default). The SQLite file retains the permissions and WAL setup enforced by `CoreDatabase`.

The entry point mounts the existing Planning API with a deliberately fail-closed identity adapter. It resolves no principal and denies every permission. This makes persistent Core initialization and API composition part of the real startup path without treating a test header, Provider Session, client-supplied principal, or unauthenticated local request as trusted identity.

## Lifecycle and failure behavior

Migration or database initialization errors abort startup before the server begins listening. SIGINT and SIGTERM stop the resource poll, drain the HTTP server, and close the Core database. The existing migrations are reused; this slice adds no schema migration and performs no data conversion.

## Deliberate limits

Planning routes remain unavailable to callers until a trusted PrincipalResolver and server-side AuthorizationPolicy are selected and implemented. Existing test identities remain injected only by tests. This work does not choose an account model, credential mechanism, identity vendor, or macOS IPC mechanism, and does not claim production authentication, Workspace filesystem fencing, or MVP-G0 acceptance.

## Verification contract

- Default composition applies the existing migrations and enables foreign-key enforcement.
- A persisted Project remains available after closing and reopening Core.
- The composed Planning API returns `UNAUTHENTICATED` for anonymous and forged test-header requests.
- SQLite integrity and foreign-key checks pass after reopening.
