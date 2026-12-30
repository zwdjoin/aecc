# AECC Cloud — Worktree Final Cleanup (2026-12-30)

## Scope and outcome

This cleanup operated in the persistent repository `/workspace/aecc`, verified as the AECC repository. The fetched `origin/main` at the start was `a12e6e551de6d7b40c192ba231493980092c76d3`. No product source or frozen product baseline was changed. No PR was merged and no local or remote branch was deleted.

- Worktrees: **24 → 5** (19 removed with `git worktree remove`; all 24 accounted for below).
- Disk before removal: **8,417,406,976 bytes total; 3,007,500,288 used; 4,963,635,200 available**.
- Disk after removal: recorded after removal in the final verification addendum below. Worktree directories shared the repository filesystem; exact released bytes are the measured available-space delta, not an estimate from directory sizes.
- The mainline archive and this report are committed and pushed on the documentation branch noted below. The resulting documentation PR is not merged.

## Worktree disposition (all 24 at start)

| # | Original path | Branch / HEAD (short) | PR / state | Result |
|---:|---|---|---|---|
| 1 | `/workspace/aecc` | `codex/docs/worktree-final-cleanup-2026-12-30` / `a12e6e5` | current root | **KEEP**; report and archive branch |
| 2 | `/workspace/aecc-acceptance-persistence` | `codex/feature/mvp1-acceptance-persistence` / `f671ad3` | no PR; commit patch-id equals merged `c086466` | **REMOVE WT** after confirming exact commit is pushed; retain branch; no duplicate PR |
| 3 | `/workspace/aecc-agent-delegation` | `codex/feature/project-membership-management-api` / `8c577d7` | #77 MERGED | **REMOVE WT**; MAEF runtime export and unique failed setup logs archived |
| 4 | `/workspace/aecc-authorization-grant-lifecycle` | `codex/feature/authorization-grant-lifecycle` / `a0ec530` | #73 MERGED | **REMOVE WT**; runtime export archived; stale Task stays VERIFYING |
| 5 | `/workspace/aecc-core-database-recovery` | `codex/feature/core-database-recovery` / `6ca9864` | #69 MERGED | **REMOVE WT**; runtime export archived |
| 6 | `/workspace/aecc-core-project-store-integration` | `codex/feature/core-project-store-integration` / `243c68a` | #68 OPEN, checks success | **KEEP**; remote branch/PR worktree |
| 7 | `/workspace/aecc-event-audit` | `codex/feature/mvp1-domain-event-audit` / `83f81c8` | #23 MERGED | **REMOVE WT**; local MAEF task diff archived |
| 8 | `/workspace/aecc-evidence-center-ui` | `codex/docs/maef-ledger-sync` / `f9839b3` | merged history; active Evidence Center | **KEEP**; service health HTTP 200, preserve runtime/data |
| 9 | `/workspace/aecc-evidence-registry` | `codex/feature/mvp1-evidence-registry` / `96b2f30` | #24 MERGED | **REMOVE WT**; conflicting local MAEF evidence copies archived as noncanonical |
| 10 | `/workspace/aecc-first-usable-core-bootstrap` | `codex/feature/first-usable-core-bootstrap` / `50dc9dc` | #67 OPEN, checks success | **KEEP**; remote branch/PR worktree |
| 11 | `/workspace/aecc-goal-progress-summary` | `codex/feature/mvp1-goal-progress-summary` / `95515dd` | #53 MERGED | **REMOVE WT**; local task snapshot and runtime export archived |
| 12 | `/workspace/aecc-goal-task-tree` | `codex/feature/mvp1-goal-task-tree` / `f7e130b` | #42 MERGED | **REMOVE WT**; runtime export archived |
| 13 | `/workspace/aecc-intervention-center-ui` | `codex/feature/mvp1-intervention-center-ui` / `394d4b1` | #44 MERGED | **REMOVE WT**; runtime export archived |
| 14 | `/workspace/aecc-local-identity-adapter` | `codex/feature/local-identity-adapter` / `c226917` | #72 MERGED | **REMOVE WT**; extra PASS check artifact archived; required main evidence stale, not reclassified |
| 15 | `/workspace/aecc-local-principal-contract` | `codex/feature/local-principal-contract` / `d639d73` | #71 merged history | **REMOVE WT**; runtime export archived |
| 16 | `/workspace/aecc-production-api-authorization` | `codex/feature/cli-first` / `b407f80` | #80 OPEN, checks success | **KEEP**; remote branch/PR worktree |
| 17 | `/workspace/aecc-provider-capability-contract` | `codex/feature/provider-capability-contract` / `7ddf555` | #70 merged history | **REMOVE WT**; runtime export archived |
| 18 | `/workspace/aecc-run-plan-details` | `codex/feature/mvp1-run-plan-details` / `1650cd8` | #55 MERGED | **REMOVE WT**; independent review and run-plan artifacts archived |
| 19 | `/workspace/aecc-task-dependency` | `codex/feature/mvp1-task-dependency` / `965c482` | #30 MERGED | **REMOVE WT**; checkpoint archived |
| 20 | `/workspace/aecc-task-run-details` | `codex/feature/mvp1-task-run-details` / `1c7cc14` | #41 MERGED | **REMOVE WT**; runtime export archived |
| 21 | `/workspace/aecc-task-run-next` | `codex/chore/maef-project-initialization` / `7465561` | #39 MERGED | **REMOVE WT**; runtime export archived |
| 22 | `/workspace/aecc-task-run-pagination` | `codex/feature/mvp1-task-run-pagination` / `c16dc63` | #54 MERGED | **REMOVE WT**; runtime export archived |
| 23 | `/workspace/aecc-task-status-filter` | `codex/feature/mvp1-task-status-filter` / `0c5e620` | #56 MERGED | **REMOVE WT**; 864,766-byte recovery snapshot archived, status remains historical |
| 24 | `/workspace/aecc-task-version-history` | `codex/feature/mvp1-intervention-decision-ui` / `b1116a8` | #65 MERGED | **REMOVE WT**; 63 unique files archived; required evidence duplicates already in main omitted |

All 19 removal candidates were checked for processes using their paths and their runtime DBs were read-only inspected. Runtime leases in those DBs were expired; no live process had a CWD in a removal candidate. Evidence Center was excluded and left running. Worktree removal did not delete branch refs.

## Archived assets

Archive directory: `docs/development/evidence/worktree-final-cleanup-2026-12-30/`.

- `MANIFEST.json` records source path, source worktree/head, content hash and byte count for each exact-file copy.
- 81 unique/conflicting MAEF, test, review, checkpoint and diagnostic source files were preserved (1,123,598 bytes, per preparation inventory). They are archival copies, not canonical MAEF ledger replacements.
- `runtime-db-snapshots.json` contains read-only JSON exports of 13 runtime databases (tasks, events/outbox and leases; 116,508 bytes). SQLite runtime databases themselves were not committed.
- Secret scan over archived files found no credential candidates.
- Key diagnostics include PR #77 setup failures (`tsx`, `better-sqlite3`, `express` missing in the failed attempts; later official PR evidence succeeded), the PR #55 independent review, PR #56 `NEEDS_REVALIDATION` recovery snapshot, and local MAEF/task record differences. These are retained as historical facts, not asserted as current test failures.

The acceptance-persistence commit `f671ad341f5092dc5a1217fe3c93ea61580c590b` was pushed to `codex/feature/mvp1-acceptance-persistence` without force. Its patch-id matches already merged `c086466e82fc44e9cd80d386bb510986e7a3d7c7`; no duplicate product PR was opened. All other removed branch refs were retained locally; no remote branch was deleted.

## MAEF investigation

Current root checks at `a12e6e5`:

- `maef progress check --project .`: exit 0, `VALID_WITH_HISTORICAL_WARNINGS`, 0 structural issues.
- `maef progress recover --project . --summary`: exit 1, `NEEDS_REVALIDATION`, `ready_to_resume=false`. The report says PR #77 changed declared verification inputs after PR #76 revalidation, making parent evidence stale and leaving a dependency evidence blocker. No dependency was removed and no historical result was rewritten.

Non-DONE Task states were inspected and left truthful:

| Task | State | Evidence / action |
|---|---|---|
| `TASK-CONTROLLED-DELEGATION` | VERIFYING | required CHECK/UI E2E evidence stale; real provider probe remains NOT_RUN/UNKNOWN; do not mark DONE |
| `TASK-MVP1-AGENT-DELEGATION-CEILING` | VERIFYING | three prior PASS results became stale after verification-input changes; revalidate on applicable descendant/head |
| `TASK-MVP1-AUTHORIZATION-GRANT-LIFECYCLE` | VERIFYING | three PASS results stale on current main; PR #73 merged; retain state pending legitimate revalidation |
| `TASK-MVP1-LOCAL-IDENTITY-ADAPTER` | VERIFYING | three PASS results stale on current main; PR #72 merged; historical extra check archived, not a substitute for final-head tests |
| `TASK-MVP1-LOCAL-RUNTIME-IDENTITY` | VERIFYING | three PASS results stale on current main; PR #74 merged; revalidation pending |

Other local runtime snapshots included a stale `RUNNING` Membership Admin state despite main task records being DONE, and expired leases. These snapshots are archived, not used to override formal current task records. No task was marked DONE by inference from merge status. No product tests were rerun because this was a cleanup/archive operation; prior test results remain bound to their actual recorded heads.

## PR and mainline check

Merged PR merge commits verified as ancestors of the fetched mainline:

| PR | Merge SHA |
|---:|---|
| #72 | `d8abc7d328f01103576406bfe2432fba170ccd07` |
| #73 | `e46b7354bdc3ce898b0ce36144b28256d6c1d13f` |
| #74 | `1420c7f312f8ec9347b0903c13b019313127b9bc` |
| #75 | `8a426015a5ce369b2af5e1b97236948b6031c7d8` |
| #76 | `a388c268276aa7df6a05aa9fa115057c9a2defc8` |
| #77 | `a12e6e551de6d7b40c192ba231493980092c76d3` |
| #81 | `b97d036677236fc94627969ea8b451bba2d93426` |

Open PRs #67, #68 and #80 have their local worktrees retained; their latest observed verify checks were successful and branches matched the corresponding remote heads. #78 and #79 are open but had no local worktree. No open PR was merged: the observed reviewDecision was empty and this cleanup does not grant additional merge authorization. No claim is made that GitHub status remained unchanged after the recorded observation.

## Retained worktrees

Exactly five remain:

1. `/workspace/aecc` — audit/report/archive branch.
2. `/workspace/aecc-evidence-center-ui` — active service (HTTP 200).
3. `/workspace/aecc-first-usable-core-bootstrap` — open PR #67.
4. `/workspace/aecc-core-project-store-integration` — open stacked PR #68.
5. `/workspace/aecc-production-api-authorization` — open PR #80.

The open PR branches #78/#79 remain remote-only; they were not recreated locally. Historical and merged branch references remain intact. The worktree count is within the requested maximum of five.

## State distinctions and remaining limits

- **Implemented:** audit and exact-file archival; Git worktree removal of 19 paths.
- **Tested:** no new product tests; MAEF structural check passed with historical warnings; Evidence Center health returned HTTP 200.
- **Verified:** archived content manifest and final Git worktree list were checked; PR merges above are in main ancestry.
- **Merged:** no PR in this cleanup was merged.
- **Accepted:** not claimed; MVP-G0 and formal product acceptance remain unchanged.
- **Remaining:** MAEF `progress recover` needs legitimate descendant evidence revalidation; several previously passing task tests are stale; real Provider remains NOT_RUN; PR #67/#68/#78/#79/#80 remain open.


## Final verification addendum

- Final filesystem measurement (`df -B1 /workspace`): total 8,417,406,976 bytes; used 2,530,152,448 bytes; available 5,440,983,040 bytes. Starting available was 4,963,635,200 bytes, so measured availability increased by **477,347,840 bytes** (about 455.2 MiB / 0.445 GiB).
- `git worktree list --porcelain`: exactly 5 worktrees remain: root, Evidence Center, PR #67, PR #68, PR #80.
- 19 `git worktree remove --force` operations completed only after the pre-removal status-to-archive coverage check; all non-disposable modified/untracked paths were in the committed archive manifest or matched an identical mainline file. Rebuildable `node_modules` and empty runtime ignore markers were not treated as unique project evidence. No process CWD was under a removal candidate.
- The local Acceptance Persistence branch SHA `f671ad341f5092dc5a1217fe3c93ea61580c590b` matched `origin/codex/feature/mvp1-acceptance-persistence`; the branch was retained.
- Archive/report commit: `fec3ba8651433e3396453c61dd5610fd96e581c9`, pushed to `origin/codex/docs/worktree-final-cleanup-2026-12-30`; documentation PR #83 created, not merged.
- Evidence Center recheck: HTTP 200. Product baseline and MAEF historical ledger were not changed.
