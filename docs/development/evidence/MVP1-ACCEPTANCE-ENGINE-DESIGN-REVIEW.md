# Acceptance Engine Design Review

- Design: `docs/architecture/AECC-MVP1-ACCEPTANCE-ENGINE-DESIGN.md`.
- Review scope: frozen PRB traceability, Goal Version snapshots, per-criterion evaluation, Evidence Version pinning, explicit acceptance records, CAS, Domain Event atomicity, Requirement observation boundary, and Goal Achieved/User Accepted separation.
- Initial result: one P2 for missing idempotent retry semantics under `NFR-005` and the Core command envelope.
- Resolution: design now requires stable idempotency keys per project/command type, a canonical semantic request hash, exact retry returning the original result and command ID without duplicate events, and conflict on reuse with a different request. The hash includes project, command type, resolved principal, expected version, and normalized payload; it excludes transport command ID, request/correlation timestamps, and the key.
- Final confirmation: the semantic hash projection and retry behavior were re-reviewed; no remaining P1/P2 findings.

This is design review evidence, not product acceptance.
