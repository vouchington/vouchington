# Valkey Data Store

## Client groups

- Session, cache, Bloom, and rate-limiter data are disposable (no persistence). The worker
  queue is `noeviction` with append-only persistence, because losing it loses jobs. Dynamic Config is
  `noeviction` too, so that settings stay in memory, but PostgreSQL holds the saved values.
- Use `primary` reads when staleness is unacceptable: auth/session checks, rate limiting, and Bloom
  ready-marker and live-filter reads. Cache reads prefer a replica.
- `bloomValkeyClient` is isolated even when it shares the cache URL, so large Bloom rebuild batches
  cannot exhaust the cache client's inflight budget.
- Flushing the dynamic-config group is safe: each service refills it from
  `dynamic_configuration_values` within a minute, or when it starts.

## What belongs here

Valkey is ephemeral, so new state goes there only when losing it costs at most a slower request, a
repeated job, or a reset rate limit. State that a person would have to redo, or that decides whether
they are allowed to do something, is a PostgreSQL row. Single-use sign-in and confirmation state
(challenges, two-factor sign-in attempts, Bluesky sign-ins) uses
`@services/authentication-challenges`, which also lets the change it protects use it up in its own
transaction, so no Valkey call runs while the account is locked.

## Worker queue

GlideMQ needs Valkey/Redis server functions (`FUNCTION LOAD` / `FCALL`). AWS ElastiCache
Serverless blocks them and is incompatible.

**Enqueue retry.** Only client-side `Reached maximum inflight requests` is retried, because Glide
rejects it before the command reaches Valkey. Other transient errors (connection close, request
timeout) are ambiguous for non-idempotent queues, since the server may already have accepted the
enqueue and a retry would duplicate jobs. `ValkeyCache` reads and `RateLimiter` commands retry
saturation internally in a separate layer.

## Shutdown order

The shared GlideMQ command client is lazy on purpose: importing the queue facade must not open a connection, and
shutdown must not close it before workers and producers finish draining.

## Related checklists

- [Rate Limiter Checklist](reference-rate-limiter-checklist.md)
- [Pub/Sub Lifecycle](reference-pub-sub-lifecycle.md)
