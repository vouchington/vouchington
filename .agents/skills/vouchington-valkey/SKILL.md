---
name: vouchington-valkey
description: Use Valkey from Vouchington backend code - deletes, batching, Lua scripts, pub/sub, and replica routing. Use before adding or changing any Valkey call, wherever the file lives.
---

# Vouchington Valkey

Load `typescript-authoring` first.

- Cursor `SCAN` and bounded deletion loops are the exceptions to batching key sets with `MGET`,
  `Batch` or Lua; single commands do not use `Batch`.
- Application Lua lives in `scripts/*.lua` in the owning package (for example
  `backend/services/jwt-session/scripts/`). Primitive conditional-unlink/idempotency-fencing scripts
  belong in `valkyries`.
- `preferReplica` routes writes to primary; choose `primary` for strongly consistent reads.
- Fill a cache that writes evict from the PostgreSQL primary; see the `vouchington-postgres` skill's read routing.
- Read a shared cache version once per request (memoize per request context or pass it down); never
  keep it beyond one request.
- Tests close every `createChannelPubSub()` subscription before optional idle-only domain
  `close*Subscriber()` teardown; shutdown uses the registered terminal owner close. Fire-and-forget
  publishes and signals attach `.catch(onError)` or a justified benign catch.
