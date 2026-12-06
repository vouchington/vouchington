# Connection Model

[Back to PostgreSQL Data Store](README.md#contents)

- `advisoryLockPool` is a dedicated set of primary connections for session advisory locks whose
  protected work may need ordinary write clients. Isolating them keeps lock holders from saturating
  `writePool` and lets unrelated lock keys progress concurrently (see the
  [session advisory lock protocol](../../overview/architecture/services/README.md)).
- Job serialization uses separate primary sessions because a protected import can acquire a vote
  lock. Sharing their connection budget could leave every import holding a session while waiting
  for another session to finish its nested vote.
- Idle-client `error` events are routed to the adapter's `onError`. PostgreSQL can close an idle
  connection during auto-pause or failover; the pool discards it, and an idle-client event alone
  does not mean a concurrent query failed.
- `pg-pool` reports a connection timeout and a queued-checkout timeout with different messages; the
  `psql` and `memberships` workers treat both as bounded job deferrals. The second can also mean
  pool saturation, so it does not by itself identify an Aurora resume.

## Pipelining

Do not set `pipeline` on the shared pool configuration. pg pipelining is a same-client submit and
would also apply to every later transaction statement, cursor, and COPY. `@vouchington/postgres`
enables it only for `psql.pipelineBatch()` and for the start of a self-owned transaction (`BEGIN`
shares the first statement's round trip), restoring the flag before release.
