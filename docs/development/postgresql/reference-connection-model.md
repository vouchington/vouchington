# Connection Model

[Back to PostgreSQL Data Store](README.md#contents)

- `advisoryLockPool` is a dedicated set of primary connections for session advisory locks whose
  protected work may need ordinary write clients. Isolating them keeps lock holders from saturating
  `writePool` and lets unrelated lock keys progress concurrently (see the
  [session advisory lock protocol](../../overview/architecture/services/README.md)).
- Job serialization uses separate primary sessions because a protected import can acquire a vote
  lock. Sharing their connection budget could leave every import holding a session while waiting
  for another session to finish its nested vote.
- `admissionLeasePool` uses one primary connection per process to check the latest heartbeat
  while a serializable admission holds a writer and the reservation lock. A second checkout from
  `writePool` could stall all admissions when that pool fills. Only run short, single-statement
  lease updates here. They must never wait on the open admission transaction or borrow a writer.
- Idle-client `error` events are routed to the adapter's `onError`. PostgreSQL can close an idle
  connection during auto-pause or failover; the pool discards it, and an idle-client event alone
  does not mean a concurrent query failed.
- `pg-pool` reports a connection timeout and a queued-checkout timeout with different messages; the
  `psql` and `memberships` workers treat both as bounded job deferrals. The second can also mean
  pool saturation, so it does not by itself identify an Aurora resume.

## Read replica

`read()` uses `readPool`, which connects to `READ_DATABASE_URL` and falls back to the primary when it
is unset. Where it is unset, both pools reach the same server: no read is offloaded and no read can
lag. A wrong pool choice therefore shows up only once a replica is attached, which is why tests
assert the pool instead of the result.

## Read plan mode

`readPool` connections start with `plan_cache_mode=force_generic_plan`, so each connection plans a
named statement once and reuses that plan. Planning our large reads takes longer than running them,
and in `auto` mode PostgreSQL kept choosing custom plans for many of them because the generic plan,
which cannot see the parameter values, had the higher estimate. Writer connections keep the default,
including reads moved there by `withPrimaryReads`, so a statement can run differently on the two
pools.

A generic plan can execute far worse than a custom one, typically for optional filters or skewed
values. To opt one statement out, run it in a transaction on `readPool` that first runs
`SET LOCAL plan_cache_mode = 'force_custom_plan'`, so the mode ends with the transaction. That costs
extra round trips. `readWithHnswSettings` and serializable transactions already set that mode.
Compare both modes with the EXPLAIN ANALYZE harness before opting a statement out. The harness gate
fails only on very large regressions, so read its timings.

An `options` parameter in the connection URL replaces the pool's startup options, including this
mode. The Vitest harness adds one, so tests run in `auto` mode unless they remove it.

## Pipelining

Do not set `pipeline` on the shared pool configuration. pg pipelining is a same-client submit and
would also apply to every later transaction statement, cursor, and COPY. `@vouchington/postgres`
enables it only for `psql.pipelineBatch()` and to send a self-owned transaction's `BEGIN` together
with its `statement_timeout` setting, restoring the flag before release. The transaction's first
statement is never pipelined behind `BEGIN`: if `BEGIN` alone failed, that statement would still run,
in autocommit.
