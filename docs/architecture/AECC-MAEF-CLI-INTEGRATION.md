# AECC MAEF CLI integration

The Task and Recovery read-only adapter pins the executable to an absolute
operator-configured path, verifies the resolved Workspace against server-side
allowed roots, uses fixed argv, strips service credentials from the child
environment, and applies bounded output and execution time.

## Version contract

The adapter explicitly supports MAEF `0.3.28` and `0.5.14`. Version matching is
exact; other releases remain incompatible until their CLI contract is tested.
Both supported versions must return the v1 Task query contract. The adapter
preserves native diagnostics and exit codes, including `NEEDS_REVALIDATION`,
without interpreting them as successful recovery or product acceptance.

The Cloud compatibility check validates the installed `0.5.14` executable,
`progress tasks` and `progress recover --summary` directly, then exercises the
same commands through the production adapter over registered server-side
Workspace bindings. It does not permit writes to project ledgers through the
AECC read-only routes.
