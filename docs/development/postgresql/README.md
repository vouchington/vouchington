# PostgreSQL Data Store

This package is the Vouchington adapter over
[`@vouchington/postgres`](https://github.com/vouchington/vouchington-platform/tree/main/packages/postgres).
It constructs the process singleton after local worktree connection guards, and keeps product
migrations, views, snapshots, and EXPLAIN ANALYZE capture here. Agent-only migration and query-change
and schema rules live in [AGENTS.md](../../../backend/data-stores/psql/AGENTS.md); query rules are in
the `vouchington-postgres` skill (queries, locks, views).

## Contents

- [Connection Model](reference-connection-model.md)
- [Transactions](reference-transactions.md)
- [Cursors](reference-cursors.md)
- [Migrations, Views, and Config-Driven](reference-migrations-views-and-config-driven.md)
- [EXPLAIN ANALYZE Framework](explain-analyze/README.md)

## Dynamic SQL

- Compose optional predicates as a parenthesized group (`sqlOrGroup()` / `sqlAndGroup()`) before
  appending them to required filters: `AND` binds tighter than `OR`, so appending `OR ...` beside
  guarded filters can let rows bypass the guards.

## Per-request query profile (API tests)

- **Repeat (N+1 suspect):** the same `/* annotation */` ran two or more times in one request. Cursor
  batches, pipelined batches, and transaction control are excluded; a per-item transaction loop is
  still caught by the statements repeated inside it.
- **Serial depth:** the largest set of non-overlapping query intervals, i.e. round trips on the
  critical path (`Promise.all` counts once, but not on a transaction client). "Round Trips" cells in
  `docs/requirements/api/**` mean serial depth. Depth is reported, not enforced.

### Enforcement and the baseline

- **Add an entry** only for a repeat that cannot be fixed in the same PR; prefer fixing it. Link an
  open issue that owns the removal, or make the entry permanent when the code needs the repeat.
- **Remove an entry** in the PR that removes the repeat. Each successful backend-unit shard uploads
  the baseline scopes its diagnostics missed. The aggregate job requires every shard's manifest and
  fails on stale scopes. Missing or malformed evidence fails without claiming a scope is stale.
  Staleness is judged on the backend-unit suite only.
- **Find stale scopes** from one complete local pass or complete Backend workflow run with
  `VITEST_DIAGNOSTICS=1`. Combine all backend-unit shard logs from that pass into one file, then run
  `NODE_ENV=test node backend/test-helpers/api/request-query-profile-stale.mts <run-log>`.
  Use the worktree's `WORKTREE_DIR`, `DATABASE_URL`, and `VALKEY_URL` printed by
  `./dev/initialize backend` inline with the command. The reader loads the API entrypoint's
  registrations without serving requests and uses the public route matcher to canonicalize
  previously collected paths. The check lists
  missing route and worker scopes separately. It treats a scope as absent only when logs contain
  diagnostics of that kind; missing or empty diagnostics cannot establish staleness. Remove only
  the named scopes, and delete an entry only when every listed scope is reported stale. Worker
  profiles remain report-only and do not enforce the request query guard.
