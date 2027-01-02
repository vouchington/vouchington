# Graceful Shutdown

Backend processes shut down in a strict sequence when they receive `SIGTERM` or `SIGINT`. The orchestrator lives in `backend/data-stores/graceful-shutdown/index.mts`.

## Shutdown Sequence

The orchestrator drives each phase in order, running every callback within a phase in parallel:

```mermaid
sequenceDiagram
  participant OS
  participant O as Shutdown orchestrator
  participant API as API server
  participant W as Workers
  participant QM as Queue monitoring
  participant H as HTTP dispatchers
  participant N as N-API runtime
  participant V as Valkey
  participant P as PostgreSQL

  OS->>O: SIGTERM / SIGINT
  opt Phase 1: traffic drain (deployed API only)
    O->>API: Keep serving, close each connection after its response
  end
  O->>O: Start force-exit timer (unref'd)
  par Phase 2: shutdown callbacks
    O->>API: Stop accepting requests, drain in-flight HTTP
  and
    O->>W: Close all BullMQ workers
  and
    O->>QM: Close stats-gathering queue instances
  end
  par Phase 3: drain callbacks
    O->>H: Close shared external and DNS-pinned dispatchers
  and
    O->>N: Mark shutting down, wait for in-flight native work
  end
  par Phase 4: close data store connections
    O->>V: Close refresh timers, then glide-mq and raw clients
  and
    O->>P: End PostgreSQL pools, including job serialization
  end
  O-->>O: Exit naturally, or force-exit timer fires
```

The web service reaches the API through the ECS Service Connect proxy, not the load balancer. The
load balancer's drain finishes before `SIGTERM`, but the proxy can still route to the stopping task
after it: staging logs showed failed calls for up to 29 seconds. Closing the port at once resets those requests, and one failed call can
fail a whole page. So the API first keeps serving with every resource still open. The force-exit
timer starts after that drain: the drain plus the graceful shutdown period must stay inside the ECS
stop timeout. A second signal skips the drain. `API_TRAFFIC_DRAIN_SECONDS` sets the drain; OpenTofu
sets it in the same task definition as the stop timeout, so one never changes without the other.

A schema reset stops the API before its replacement starts, so the drain cannot cover it.

PostgreSQL closes its lazily populated pools. Their combined maxima describe a worst-case
per-process connection budget, not connections reserved at process start. The force-exit timer
exists for N-API handles (such as `@glidemq/speedkey` threadsafe functions) that keep the event
loop alive after every JS connection closes.

## Registration APIs

Valkey concern packages self-register with `@data-stores/graceful-shutdown` on import, so loading
`@data-stores/valkey-pubsub`, `@data-stores/valkey-rate-limiter`, or
`@data-stores/valkey-glide-mq` is enough to wire their shutdown cleanup without importing the
`@data-stores/valkey` barrel.

## One-Off Commands

One-off entrypoints that must make successful cleanup part of their result contract use
`shutdownDataStoresForOneOffCommand()`. Unlike signal shutdown's best-effort reporting, this path
is quiet and rejects with every Valkey/PostgreSQL close failure after attempting both stores. Its
force-exit timer stays referenced while cleanup is pending, so an unresolved close is bounded; it
becomes unref'd after cleanup settles and fires only when a residual native handle prevents natural
termination. Any force-exit is nonzero: even after cleanup succeeds, a residual handle is not a
clean one-off termination. The Valkey admin command emits completed operation evidence before
starting strict shutdown, so a cleanup failure cannot hide a destructive operation and invite an
unsafe retry.

## N-API Runtime Drain

Shutdown marks the native runtime as shutting down and waits for in-flight native promises to settle. This prevents V8/N-API teardown crashes where native completion callbacks fire after Node.js has started destroying the JS environment.

## Test Teardown

Test teardown drains native work before closing data store connections. It uses a direct cleanup
path rather than signal handling, and each test remains responsible for its queued jobs. The main
process owns shared test connections, so its teardown must expose handles that prevent a clean exit.
A bounded teardown and process-resource snapshots make a genuine hang diagnosable even when routine
diagnostics are disabled. Main-process teardown cannot detect resources leaked inside a test fork,
so `@vouchington/vitest/diagnostics` follows resource growth across the fork's whole sequence
of test files.

## Related

- Process lifecycle rules: [../../../backend/AGENTS.md](../../../backend/AGENTS.md)
- [Runtime Timeouts](../../development/runtime-timeouts.md#principle-sse--long-lived-connection-duration-under-fargate-spot) — the Fargate Spot interruption-notice window that SSE/long-lived connections must degrade within; distinct from this doc's own `GRACEFUL_SHUTDOWN_PERIOD_SECONDS` force-exit timer above — don't conflate the two
