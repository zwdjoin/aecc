# MVP-1 mainline revalidation record

Baseline: main `980a1ad89bfa26e57cb82da66f02964a38d71355`, after PR #46.

The previous MAEF evidence was stale where its declared inputs had changed.
The following checks were run against this mainline baseline and recorded in
the immutable MAEF test ledger:

| Existing task | Revalidation evidence | Result |
| --- | --- | --- |
| Task Dependency (PR #30) | `npm run check`, `npm run build` | 150 tests and security check passed; build passed |
| Application Services API (PR #21) | `npm run check`, `npm run build` | 150 tests and security check passed; build passed |
| Agent Run Monitoring (PR #9, #11) | `npm run check`, `npm run test:e2e` | 150 tests and security check passed; 30 E2E passed |
| Workspace Status async race (PR #37) | `npm run check`, `npm run build` | 150 tests and security check passed; build passed |
| Goal / Requirement persistence (PR #20) | `npm run check`, `npm run build`, main CI run `52274365930` | All passed on `980a1ad` |

These are verification updates for existing merged work, not new product
acceptance. Runtime Identity design remains `VERIFYING`: its reviewed design has
no task-scoped test record accepted by the current MAEF completion contract.
The production authentication provider and account model remain undecided.
Task View real-workspaces verification and Controlled Delegation revalidation
remain open.

MAEF `progress check` returns `VALID_WITH_HISTORICAL_WARNINGS`; the three
legacy `STATUS.md` digest warnings are unchanged. Formal product acceptance is
not assessed, AECC-PRB-1.0 remains frozen, MVP-G0 remains OPEN / NOT YET PASSED,
and macOS/Tauri remains deferred.
