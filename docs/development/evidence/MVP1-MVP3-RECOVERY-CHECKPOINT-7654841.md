# AECC Cloud recovery checkpoint

- Main after PR #50: `7654841f9b9e3359096a7f6d8481f77336cd7028`.
- Main CI: run `52285930309`, success.
- MAEF CLI: user-level `maef 0.5.14` in the persistent Cloud workspace; project ledger revision 81, `VALID_WITH_HISTORICAL_WARNINGS`, no current issues. Three historical `STATUS.md` digest warnings remain unchanged.
- Current MAEF verification: Task View and Runtime Identity design/default wiring are current; Worktree identity and Workspace lifecycle records are current; Controlled Delegation check and E2E are current.
- Controlled Delegation remains VERIFYING because `REAL-AUDIT-DELEGATION-93D235E` is stale. Its original fixture says `modelExecuted: false`; this is not a real Codex model execution. Do not retry that external execution without an available, explicitly authorized Codex Runtime.
- Cloud Worktree identity tests and Core generation-fenced lease tests pass, but OS process fencing, direct filesystem write interception, and trusted release inspection are not implemented or accepted.
- Production PrincipalResolver/AuthorizationPolicy and provider/account selection remain unresolved. The production app does not expose test identity by default.
- AECC-PRB-1.0 remains frozen. MVP-G0 remains OPEN / NOT YET PASSED. macOS/Tauri validation remains deferred.

## Resume sequence

1. Read `AGENTS.md`, the MAEF Skill, this checkpoint, and current MAEF ledger.
2. Confirm the active Cloud Workspace and `maef 0.5.14` before using project state.
3. Resume from `TASK-CONTROLLED-DELEGATION` only if a genuine authorized Codex Runtime is available; otherwise keep its real-execution test unresolved.
4. Continue with dependency-free product work only. Do not choose a production authentication provider/account model without the required product decision.
