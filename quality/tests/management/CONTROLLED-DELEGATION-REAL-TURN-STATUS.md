# Controlled Delegation real-turn evidence status

- The historical `REAL-AUDIT-DELEGATION-93D235E` artifact is a `real-metadata-replay` and records `modelExecuted: false`. It remains preserved, but it does not prove that a real model turn was executed.
- Codex CLI `0.172.0-alpha.2` real-turn probe failed during token refresh. The user chose to defer reauthentication, so the real-turn scenario is `NOT_RUN` for this revalidation.
- Local `npm run check` and the 50-case Playwright UI suite were rerun separately. They validate the local automated/UI surface only and do not substitute for real Provider execution.
- AECC-PRB-1.0 and MVP-G0 acceptance status are unchanged.
