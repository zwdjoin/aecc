# Evidence Registry CI Evidence

- PR: [#24](https://github.com/zwdjoin/aecc/pull/24)
- PR head: `96b2f30ea66ca7c4125287aa58520ae51a732e3e`
- PR workflow: GitHub Actions run `52190762021` (run number 246), `CI / verify`, success.
- PR CI steps: `npm ci`, `npm run check`, Playwright Chromium install, and `npm run test:e2e`; all completed successfully.
- Merge commit: `30b1f52e35ee343d2da7a9bd6856fe96e2eea5d6`.
- Mainline workflow: GitHub Actions run `52191009872` (run number 247), `CI / verify`, success, including the same check and browser E2E steps.
- Mainline verification: `origin/main` was fetched and resolved to the merge commit above.

PR and mainline CI remain distinct from formal product acceptance. MVP-G0 remains OPEN / NOT YET PASSED.
