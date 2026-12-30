## Summary
- Add immutable, project-scoped Run Attempt identities, append-only attempt events and idempotent command receipts.
- Add version-fenced attempt start/observation/cancel APIs with result, failure, timeout, resource usage and retry safety.
- Unknown or reconciliation-required outcomes block retry; cancellation remains pending until confirmed.
- Extend the Run Management design and add migration 0013 with migration rollback, CHECK/FK, transaction, concurrency, backup and API coverage.

## Verification
- `npm run check` — PASS (162 tests and security check).
- `npm run build` — PASS.
- `npm run test:e2e` — PASS (43/43).
- MAEF Task `TASK-MVP1-RUN-ATTEMPT-LIFECYCLE` is VERIFYING; required evidence is bound to implementation commit `473050fa4d05689bc33c0d6936e9fe4599533fbb`.

This persistence/API slice records explicit trusted observations but does not dispatch or verify a real Provider. AECC-PRB-1.0 remains frozen; MVP-G0 remains OPEN / NOT YET PASSED.
