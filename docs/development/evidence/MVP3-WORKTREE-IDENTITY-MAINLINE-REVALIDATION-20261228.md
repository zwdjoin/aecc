# Worktree Identity Mainline Revalidation — 2026-12-28

## Scope

This is a regression revalidation of the merged Worktree identity code on the current mainline baseline. It is not a new Worktree containment/fencing security acceptance and does not complete the full MVP-3 Workspace lifecycle.

## Source and results

- Mainline baseline tested: `69a2a0628d57c53e423517004429089a8d1d80db` (PR #33 merge commit).
- `npm run check`: PASS; 141 tests passed, 0 failed; security check passed.
- `npm run build`: PASS; TypeScript and Vite production build completed.
- Detailed outputs: `MVP3-WORKTREE-IDENTITY-REVALIDATION-69A2A06-CHECK.log` and `MVP3-WORKTREE-IDENTITY-REVALIDATION-69A2A06-BUILD.log`.
- MAEF immutable test records: `CHECK-MVP3-WORKTREE-ID-69A2A06` and `BUILD-MVP3-WORKTREE-ID-69A2A06`.
- MAEF revalidation Task: `TASK-MVP3-WORKTREE-IDENTITY-MAINLINE-REVALIDATION`, stage `DONE`, implementation/test baseline `69a2a...`.

## Evidence boundary

The original `TASK-MVP3-WORKTREE-IDENTITY` remains unchanged at implementation commit `a7f304b5bf85eb232d0bc100bb0644062bff4be4`. MAEF rejected attaching tests run at `69a2a...` to that original task because its recorded test contract requires the test commit to match the implementation commit. Its old required tests therefore remain `STALE`; this report does not relabel them as current. The new Task records successful regression/build evidence against the current mainline without altering the original ledger entries.

The first check attempt in this clean Worktree exited 127 because dependencies were not installed (`tsx: not found`). A lockfile-pinned `npm ci` then succeeded, and the full check/build reran successfully. The first-attempt note is kept separately; it is not represented as a successful test.

## Environment and acceptance status

MAEF 0.5.14 was already installed at `/workspace/.venvs/maef-0.5.14/bin/maef`; the current Cloud user's `~/.local/bin/maef` now links to that installation and was verified from a new shell. `maef doctor --project .` reports runtime CLI `AVAILABLE` at 0.5.14. Its output is preserved in `MAEF-CLOUD-DOCTOR-CURRENT-TASK-20261228.json`; it also reports no project framework lock, unknown host-plugin compatibility, and explicitly does not validate a CLI runner. The Cloud platform's new-Task initialization/Doctor path is not exposed by the available environment controls, so cross-Task persistence remains unverified.

Global MAEF progress check is `VALID_WITH_HISTORICAL_WARNINGS`, with no current schema issues and the three preserved V0.3 digest warnings. `MVP-G0` remains `OPEN / NOT YET PASSED`; macOS/Tauri validation remains deferred.
