# Cursors

[Back to PostgreSQL Data Store](README.md#contents)

`createAsyncGeneratorFromCursor` ([cursors.mts](../../../backend/data-stores/psql/cursors.mts)), from
`@vouchington/postgres`, wraps `pg-cursor` for large reads that must not materialize the full result set. Batch size bounds memory; scheduled
callers also provide a DynamicConfig `maxRows` budget so one run reads a bounded number of rows.

A cursor holds its connection until it closes. A job that enqueues jobs, calls another service, or
saves progress for each batch reads keyset pages with `executeHandlerWithKeysetPages`
([keyset-pages.mts](../../../backend/data-stores/psql/keyset-pages.mts)) instead: each page is its
own query, so no connection is held while the batch is handled. `readKeysetPages` is the same walk
for a caller that consumes the batches as an async iterable. Pages do not share a snapshot, so the
job must tolerate rows changing between them.

## Retained queue sweeps

Periodic roots enqueue one deduplicated live job per logical sweep scope; the worker saves fixed
bounds before selecting work and the exact cursor after each successful enqueue, so repeated
scheduler roots cannot multiply unfinished sweep chains. Independent scopes must not share a
retained ordering slot, because a delayed job keeps that slot in GlideMQ. Manual events with
distinct fixed windows keep their own scope so coalescing a scheduled sweep cannot discard newer
event fanout.
