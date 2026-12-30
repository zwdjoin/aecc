# Cloud Disk Investigation and Safe Cleanup

**Date:** 2026-12-30  
**Workspace:** `/workspace/aecc-production-api-authorization`  
**Branch at inspection:** `codex/feature/local-owner-bootstrap` (`dd225f6a54b4d69f64e57fb573dc897c63917e82`, present on `origin`)

## Findings

| Measurement | Before cleanup | After cleanup |
|---|---:|---:|
| Root and `/workspace` overlay | 7.9 GiB total; 7.5 GiB used; 408 KiB available | 7.9 GiB total; 7.2 GiB used; 271 MiB available |
| Root inode use | 329,323 / 524,288 (63%) | 329,323 / 524,288 (63%) |
| `/tmp/codex-swift` separate volume | 20 GiB total; 244 MiB used; 19 GiB available | unchanged |
| `/workspace` apparent size | about 5.9 GiB | unchanged |
| `/tmp` apparent size | about 789 MiB | about 762 MiB |

The root volume is an `overlay` filesystem mounted at `/` and shared by `/workspace` and `/tmp`. `du -x` over `/` reports much more than the writable overlay quota because it includes lower image layers; `df` is the capacity measurement for the writable root. Inodes were not exhausted. `lsof +L1` found no deleted open files. No active `npm ci` or install process was found. A long-running `npm run start` process in another workspace was left untouched.

The workspace contains 41 Git worktrees and roughly 5.3 GiB of `node_modules` directories. They were preserved, as were Git objects, `.maef/runtime/`, all uncommitted files, and all worktrees. The active repository remained at the same pushed commit. Its pre-existing untracked entries (`.maef/runtime/` and `node_modules`) remained present after cleanup.

The historical 60 GiB observation could not be corroborated from logs available in this instance. The current Cloud environment reports a source configuration version different from the latest published configuration version. This, together with the current 8 GiB overlay mount, makes an environment/configuration or mount difference plausible; available evidence does not establish the exact historical cause. Worktree count does not explain the difference in provisioned capacity. Cleanup recovers writable space but cannot change the 8 GiB allocation. If the 60 GiB observation was from a previous task, compare that task's environment configuration and mount metadata before changing the current environment.

## Cleanup performed

Only exact, old temporary test fixtures and re-downloadable npm download caches were removed after checking age/content and that no process held them. These paths were outside the repository and were not formal SQLite databases:

| Path(s) | Type / size before | Reason | Recoverability |
|---|---:|---|---|
| `/tmp/aecc-core-project-registry-RhUz4r`, `/tmp/aecc-core-project-registry-lqX9tG` | completed SQLite test fixtures, 1.1 MiB each | Test fixture directories dated 2026-12-29; no process references | Recreated by tests |
| `/tmp/aecc-app-auth-KMvouC` | empty test directory, 4 KiB | Completed test fixture; no process references | Recreated by tests |
| `/tmp/aecc-npm-cache` | 48 MiB | Old task-scoped npm download cache | Re-downloadable |
| `/tmp/aecc-mvp1-npm-cache`, `/tmp/aecc-evidence-npm-cache`, `/tmp/aecc-acceptance-npm-cache`, `/tmp/aecc-runtime-identity-npm-cache`, `/tmp/aecc-first-usable-npm-cache`, `/tmp/aecc-provider-capability-npm-cache` | 37 MiB each | Old task-scoped npm download caches; no install process active | Re-downloadable |

The caches totaled about 270 MiB; fixture directories totaled about 2.2 MiB plus the empty directory. `df` rose from 408 KiB to 271 MiB available (about 270 MiB recovered; filesystem accounting rounds values). No other cleanup was performed.

## Unresolved items and prevention

- The current root overlay is still 97% used. This is enough for the current CLI slice, but not a comfortable margin for fresh dependency installation or large builds.
- Do not routinely duplicate task-scoped npm caches on the 8 GiB root. If more build space is needed, put disposable build/cache data on `/tmp/codex-swift` only after confirming that tooling supports the mount and that it is writable in the active task.
- Keep a single shared dependency installation where project/worktree ownership is understood; do not delete existing `node_modules` as a space shortcut.
- Check `df -hT` before dependency installation or full builds. Consider updating/recreating the Cloud environment from the latest published configuration if a larger persistent root is required; do not assume the separate 20 GiB volume replaces the root overlay.
- Keep the prior 60 GiB measurement as unverified until its environment ID, config version, and mount output are available.
