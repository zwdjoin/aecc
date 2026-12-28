# MVP-1 Task / Run Board post-merge record — 2026-12-28

## Product delivery

- PR #38: https://github.com/zwdjoin/aecc/pull/38
- Implementation commit: `c3ca588d9cdb6198d545c59c72bef9061f10b5a5`
- Merge commit: `fdb62db0904e6de9112c6657ff7bb32a27d45c1c`
- The project UI reads project-scoped Task and Run APIs, validates returned project identity, fences stale refresh completions, and exposes no writes or dispatch controls.
- Task completion remains distinct from Goal acceptance. AECC-PRB-1.0 remains frozen; MVP-G0 remains OPEN / NOT YET PASSED.

## Verification

- `npm run check`: PASS; 150 tests and security check.
- `npm run build`: PASS.
- Playwright `tests/isolation.spec.ts`: 20/20 PASS, including out-of-order Task refresh completion.
- Independent final-head review: no P1/P2 findings.
- PR #38 required verify checks: both PASS (runs 52251378522 and 52251386064).
- Merge main CI run 52251612238 was still in progress at record time; do not infer its result.

## MAEF recovery

- MAEF CLI: 0.5.14 at `/workspace/.venvs/maef-0.5.14/bin/maef`; fresh-shell PATH activation had already been verified.
- Root cause for `maef task show` failing in this checkout: `.maef/project.json` was absent. `maef project audit --path .` identified the missing project metadata while `.maef/progress.json` remained readable.
- After formal `maef project init`, `maef doctor --project .` detected MAEF 0.5.14 and Codex CLI 0.172.0-alpha.2. The project lock remains unconfigured and framework compatibility remains UNKNOWN.
- The legacy Progress ledger remains `VALID_WITH_HISTORICAL_WARNINGS` with three pre-existing `STATUS.md` digest warnings, no structural issues, and formal acceptance `NOT_ASSESSED`.
- Historical evidence was not edited. MAEF Progress task records and test records were not altered by this closeout because the native task registry is a separate runtime SQLite store and the relevant legacy Task records remain stale or lack these generated test record IDs.
- A native MAEF Task `TASK-MVP1-TASK-RUN-BOARD-UI-20261228` was created to preserve the work item in the current Cloud runtime. Its native status was `CREATED`; it is not represented as DONE in the repository Progress ledger.

## Remaining work

- Poll merge main CI for run 52251612238 and update the recovery checkpoint.
- Reconcile MAEF Progress evidence through supported native ledger interfaces without rewriting historical records.
- Continue Task details/dependencies and Run timeline UI as separate authorized slices; production write APIs remain blocked on trusted identity integration.
- Full physical Worktree containment/fencing and macOS/Tauri validations remain open. MVP-G0 is not passed.
