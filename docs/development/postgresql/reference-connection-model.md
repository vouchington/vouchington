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

## Pipelining

Do not set `pipeline` on the shared pool configuration. pg pipelining is a same-client submit and
would also apply to every later transaction statement, cursor, and COPY. `@vouchington/postgres`
enables it only for `psql.pipelineBatch()` and for the start of a self-owned transaction (`BEGIN`
shares the first statement's round trip), restoring the flag before release.
