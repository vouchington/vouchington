# Transactions

[Back to PostgreSQL Data Store](README.md#contents)

## Lock scope

Account deletion uses the `users` row as a privacy fence. The existing
[`fn_lock_active_user_for_mutation`](../../../backend/data-stores/psql/migrations/0621-00-00-user-deletion-requests.sql)
protocol keeps an in-flight user-owned write ahead of deletion or rejects it once deletion starts.

For copyright legal races, the `copyright_notices` row is the lockable root for everything
belonging to one case. The `copyright_notice_email_intakes` row is the lockable root for an
email that has yet to be linked to a case.

Evidence can span cases. A purge collects detached object IDs in a Node Set across all child pages
and the initial intake. It sorts the whole set by UUID before splitting it into batches. Each
batch locks the registry rows in ascending order, then a separate statement
checks both reference tables so it sees attachments committed during the wait. Taking old
object locks during a page would let two cases acquire the same rows in opposite orders.

The PostgreSQL lock check records reviewed sites in
[`.no-mistakes/postgres-locks.json`](../../../.no-mistakes/postgres-locks.json).
The `lock-reason:` annotation beside a lock identifies the conflicting writers and what the lock
prevents.

For shared image objects, `image_storage_objects` is the lockable root per storage key
(`<sha256 hex>-<id>`). Uploaders lock the active row (`retired_at IS NULL`) with `FOR NO KEY UPDATE`
before attaching `sha_256` and `s3_key` to `images`. Deleters lock the row by `s3_key`, then check
in a separate `READ COMMITTED` statement that no live, processing, or quarantine-pending `images`
row uses it before setting `retired_at`. Keys are never reused: an upload after retirement mints a
new row and key, and a retired row stays until its S3 object and renders are removed.

## Serializable planner settings

`beginTransaction({ serializable: true })` and `beginBoundedTransaction({ isolationLevel:
'serializable' })` set `enable_seqscan = off` and `plan_cache_mode = force_custom_plan` for the
transaction. Under SERIALIZABLE, a sequential scan takes a predicate (SIREAD) lock on the whole
relation, and the planner picks one for any table of a few pages, foreign-key checks included. Two
transactions that touch unrelated rows of a small table then abort each other with `40001`, which
callers report as `409` ([#7585](https://github.com/vouchington/vouchington/issues/7585)). Index scans
lock only the tuples and index pages they read. `force_custom_plan` makes a connection's cached plans,
such as foreign-key checks, replan under the setting. A tiny index can still be a single leaf page,
so inserts into it can still conflict with readers of that page.

EXPLAIN scenarios do not apply these settings, so plans they report for SERIALIZABLE callers can
differ from what those callers run.
