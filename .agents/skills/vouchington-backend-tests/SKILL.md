---
name: vouchington-backend-tests
description: Write or fix a Vouchington backend Vitest test or fixture - shared dirty database, failure injection, GlideMQ and emitter waits. Use before adding or changing a test anywhere under backend/.
---

# Vouchington backend tests

Load `test-authoring`, `testing-rules` first.

- Tests share one dirty, parallel database.
- Inject database failures with a throwing [`QueryExecutor`](../../../backend/test-helpers/injected-failures.mts)
  passed through the real transaction, never DDL or locks.
- Bound a GlideMQ `completed`, `failed`, or drained wait with `waitForRealGlideEvent`, and a
  QueueEvents (`delay-changed`, `added`, `retrying`) or SQS consumer (`message-deleted`,
  `poll-error`) wait with `waitForEmitterEvent`; the helpers' default deadline rejects a stall by name before the test
  timeout. A caller that must outlast a longer clock passes its
  own deadline, still under that test's timeout. A bare `worker.once` on those events hangs the shard
  until the runner kills it.
- Never pause a registered queue domain: the pause is one PostgreSQL row that every test process
  reads, so another test's jobs stall. Pause a made-up domain (`test-<uuid>`), or a whole queue in a
  Valkey namespace the test file owns.
- Tests that import live `Worker` singletons close them before completion: `backend-data-stores`
  runs with `isolate: false`.

## Helper for each boundary

- In `beforeAll`, clear the fork-local queue with `await queue.obliterate({ force: true })` before
  `await import(...)`. A live worker immediately consumes earlier tests’ jobs. Return `() => worker.close()`.
- Queue assertions read the enqueued job by returned id (`readEnqueuedJob`, `readAllQueueJobs`), not the `waiting` state.
- AWS calls reach a local [AWS Emulator](../../../docs/development/reference-tests-parallel-safety-and-test-root-hygiene.md#aws-calls-reach-the-aws-emulator), not a mock. Other provider wire behavior is replayed with `createProviderReplay()`.
- Route tests use `createRequest()`, which assigns a unique forwarded IP per agent so rate-limit buckets stay isolated; a test that asserts shared rate limiting overrides `x-forwarded-for` itself.

Details and reasons: [parallel safety](../../../docs/development/reference-tests-parallel-safety-and-test-root-hygiene.md).
