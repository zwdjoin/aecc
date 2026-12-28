# MVP-1 integrated verification baseline

Baseline mainline commit: `2ae2553f3df58b0cc13bfd9acf66e54fdd9f32c8` (PR #29 merge). Its tree is `e7d653c7dcf5a6ca93a8baebba759e0e59017887`.

The original feature commits, final reviewed PR heads, and merge commits remain distinct:

| MAEF task | Original implementation commit | Final PR head | Merge commit |
| --- | --- | --- | --- |
| `TASK-MVP1-GOAL-DEPENDENCY` | `aef4207c8c1c2e1629c2d807f627db8bb4ef0dfc` | `3e1a888a0877fba243b7e27ba0c83ef0550656fe` (PR #22) | `20b8534659c446996ffa09fe1242f454f2857967` |
| `TASK-MVP1-DOMAIN-EVENT-AUDIT` | `93d275153deff6b24a20e70f719fc4bea9225c7e` | `83f81c8abee6f22d6dd3fe45268e90d4eceb4c23` (PR #23) | `a6c12695c994ad25bacdfad941be2b9e82754614` |
| `TASK-MVP1-EVIDENCE-REGISTRY` | `96b2f30ea66ca7c4125287aa58520ae51a732e3e` | `96b2f30ea66ca7c4125287aa58520ae51a732e3e` (PR #24) | `30b1f52e35ee343d2da7a9bd6856fe96e2eea5d6` |
| `TASK-MVP1-ACCEPTANCE-ENGINE` | `9e0fbf75d90d0650b0892620c90fdd726d5c5374` | `9e0fbf75d90d0650b0892620c90fdd726d5c5374` (PR #25) | `a0de6df9ee1267711985af985547d2e0c93fbb9b` |
| `TASK-MVP1-TASK-MANAGEMENT` | `c1424b719ce87586b0f7ae3b1ed1c2bb48065309` | `7c467118f3f90b15be2e77aba7a4e419d3912c22` (PR #26) | `d7730216d5de855e169c5ee1485dde8d20a43133` |
| `TASK-MVP1-HUMAN-INTERVENTION` | `3e709e4fb8830af22b69260b5617fd90f8562540` | `e96703f16126c5bbec92ce60689cf3b6acde8c36` (PR #27) | `3b2e6166656d3b8e100dfab95b27ace0f85fcbb2` |
| `TASK-MVP1-RUN-MANAGEMENT` | `d33c77e90379575c383f03c398b16bdd63a2b283` | `2444d54f2f27b00a144430f966c2166c3ff8da50` (PR #28) | `65012c8a8d08483fbec47ed55308bd56aeaee951` |
| `TASK-MVP1-CI-TEST-STABILITY` | `8c3ba665f6481e2c46178aa456365380826507e9` | `541e54737e8efa6c85930f7838b5a8303b24e3fc` (PR #29) | `2ae2553f3df58b0cc13bfd9acf66e54fdd9f32c8` |

The `implementation_commit` in the revalidated MVP-1 feature task records is set to the integrated verification baseline above so new test records bind to the exact tree they exercised. CI stability now references new immutable mainline `check` and `build` records. Original feature implementation commits, PR heads, and merges remain preserved here and visible in GitHub; historical test records were not edited or deleted. Original feature implementation commits, PR heads, and merges are preserved in this map and remain visible in GitHub. Historical test records were not edited or deleted.

## Verification

- Mainline GitHub Actions CI [run #272](https://github.com/zwdjoin/aecc/actions/runs/52216168784), commit `2ae2553f3df58b0cc13bfd9acf66e54fdd9f32c8`: `npm run check`, Playwright browser setup, and `npm run test:e2e` all succeeded.
- Local `npm run build` on the same commit succeeded. Log: [MVP1-MAINLINE-BUILD-2AE2553.log](MVP1-MAINLINE-BUILD-2AE2553.log).
- PR #29 merge commit and CI were confirmed through GitHub. Mainline CI covers the integrated tree; it does not turn PR merge or CI into AECC product acceptance.

## State boundary

These records establish engineering verification at the integrated baseline. AECC-PRB-1.0 remains frozen. MVP-G0 remains OPEN / NOT YET PASSED. macOS/Tauri validation remains deferred.
