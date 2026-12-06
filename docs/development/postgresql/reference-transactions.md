# Transactions

[Back to PostgreSQL Data Store](README.md#contents)

## Lock scope

Account deletion uses the `users` row as a privacy fence. The existing
[`fn_lock_active_user_for_mutation`](../../../backend/data-stores/psql/migrations/0621-00-00-user-deletion-requests.sql)
protocol keeps an in-flight user-owned write ahead of deletion or rejects it once deletion starts.
The PostgreSQL lock check records reviewed sites in
[`.no-mistakes/postgres-locks.json`](../../../.no-mistakes/postgres-locks.json).
The `lock-reason:` annotation beside a lock identifies the conflicting writers and what the lock
prevents.
