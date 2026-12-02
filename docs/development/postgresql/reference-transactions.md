# Transactions

[Back to PostgreSQL Data Store](README.md#contents)

Newly owned transaction scopes use an explicit `await using` resource from `@vouchington/postgres`
(see [transactions.mts](../../../backend/data-stores/psql/transactions.mts)): it rolls back unless
`commit()` succeeds, and post-commit actions run only after that commit. `withTransactionOptions`
is only for joining a client already inside a transaction, because a nested scope must not own the
outer commit or rollback.

## Nested clients and transaction probes

Joining versus opening a transaction on a **borrowed** client needs the `SAVEPOINT` /
`RELEASE SAVEPOINT` probe from `ratchet-backend:node-postgres-transactions`. Owned transactions
acquire their own idle connection and need no probe. The skill also defines how each probe error is
handled. Use raw `client.query` for the probe so the expected `25P01` is not recorded as a query
error in `pg_query_timing`.

## Why `getTransactionStatus()` is not a replacement

`ratchet-backend:node-postgres-transactions` explains why the getter cannot replace the probe.
Upstream `pg`'s own tests run a follow-up `SELECT 1` before asserting `E`. Do not swap the
SAVEPOINT probes for the getter until upstream documents and tests a safe immediate `E`, and do not
patch `pg`.

## Lock scope

See [`ratchet-backend:postgres-locking`](https://github.com/jongleberry/ratchet-stack/blob/main/plugins/ratchet-backend/skills/postgres-locking/SKILL.md)
for the locking rules and the [Vouchington PostgreSQL skill](../../../.agents/skills/vouchington-postgres/SKILL.md)
for repository-specific rules.

Account deletion uses the `users` row as a privacy fence. The existing
[`fn_lock_active_user_for_mutation`](../../../backend/data-stores/psql/migrations/0621-00-00-user-deletion-requests.sql)
protocol keeps an in-flight user-owned write ahead of deletion or rejects it once deletion starts.
The PostgreSQL lock check records reviewed sites in
[`.no-mistakes/postgres-locks.json`](../../../.no-mistakes/postgres-locks.json).
The `lock-reason:` annotation beside a lock identifies the conflicting writers and what the lock
prevents.
