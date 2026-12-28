# Original Mainline CI Failure

- PR: #28, merged to main as `65012c8a8d08483fbec47ed55308bd56aeaee951`
- GitHub Actions run: [CI run 52215025040](https://github.com/zwdjoin/aecc/actions/runs/52215025040)
- Job: `verify` (job `161467512964`)
- Command: `npm run check`
- Result: failed, exit code 1; 126 tests passed and 1 failed.
- Failing test: `fixed adapter is idempotent, streams only safe metadata and distinguishes exit from turn success` in `server/delegation.test.ts`.
- Failure: cleanup raced asynchronous state persistence and received `ENOTEMPTY` removing the fixture `data` directory.
- The test passed on isolated rerun; this original failure remains recorded as FAIL. The follow-up fix replaces fixed-delay cleanup with polling for persisted terminal state.
