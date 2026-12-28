# Acceptance Engine CI evidence

## Pull request validation

- Repository: `zwdjoin/aecc`
- Pull request: [#25](https://github.com/zwdjoin/aecc/pull/25)
- Tested head: `9e0fbf75d90d0650b0892620c90fdd726d5c5374`
- GitHub Actions workflow run: [#249](https://github.com/zwdjoin/aecc/actions/runs/52193982652)
- Result: success. The `verify` job completed `npm ci`, `npm run check`, Chromium installation, and `npm run test:e2e` successfully.

## Mainline validation

- Merge commit: `a0de6df9ee1267711985af985547d2e0c93fbb9b`
- GitHub Actions workflow run: [#250](https://github.com/zwdjoin/aecc/actions/runs/52194248160)
- Result: success. The `verify` job completed `npm ci`, `npm run check`, Chromium installation, and `npm run test:e2e` successfully.

These records describe CI only. They do not assert formal product acceptance or MVP-G0 passage.
