# Deployed Error Investigation

This public guide describes the safety boundary for investigating a deployed
error. Executable commands, account selection, resource identifiers, and
provider-specific access procedures belong in the private `vouchington-infra`
operator runbooks.

## Staging post-deployment audit

Confirm the intended environment and a separate version/completion timestamp
for every independently deployed component. A failed, cancelled, or skipped
component is undeployed; compare it with its last confirmed deployment.
Compare bounded windows immediately before and after each deployment. Empty
post-deployment windows are inconclusive, not healthy.

An authorized operator may use the private runbook to inspect alarms,
application logs, error monitoring, and dead-letter queue counts. Keep that
inspection read-only: report only component, deployment version, time window,
count, and redacted event class. Do not print or persist payloads, receipt
handles, tokens, account identifiers, or resource names. Never acknowledge,
delete, redrive, or purge queue messages during diagnosis.

Deployed services write redacted errors to the console even when Sentry is enabled.
For platform eval rejections, correlate the job and provider request IDs with the bounded provider explanation when available.

Error monitoring is optional. Missing or invalid monitoring configuration
disables telemetry without blocking the application; investigate through the
remaining approved signals. Stop on denied access, an environment mismatch, or
an action that would mutate data or infrastructure.

## Slow API requests

The API writes one stdout line for each request that took one second or more, measured until the
response closed
([`slow-request-log.mts`](../../backend/api/context/slow-request-log.mts)). Event streams are not logged.

```text
[slow-request] GET /api/v1/feeds/rss_feed_items/:feed_type status=200 total_ms=2140 first_byte_ms=310 queries=41 summed_query_ms=3900 slowest_queries=getRssFeedItemFeedIds:1x:1200ms,getRssFeedItemsByIdBatch:2x:640ms
```

| Field             | Meaning                                                                          |
| ----------------- | -------------------------------------------------------------------------------- |
| route             | Registered pattern, or `unmatched`; never the path or query string               |
| `status`          | Response status, or `-` when no headers were sent                                |
| `client_aborted`  | Present only when the response closed before it was fully written                |
| `first_byte_ms`   | Time until the response headers were written                                     |
| `summed_query_ms` | Queries overlap, so this is not wall time and can exceed `total_ms`              |
| `slowest_queries` | Up to five query annotations as `name:<count>x:<summed>ms`, largest summed first |

A query's duration includes the wait for a pool connection, except on a borrowed client such as a
transaction's. A cursor's duration lasts until it closes.

Outside production (staging and local), API responses also carry a `Server-Timing` header, which
browser devtools show in the request's timing view
([`server-timing.mts`](../../backend/api/context/server-timing.mts)). Event streams get none.

```text
server-timing: ttfb;dur=41.7, db;dur=58.3;desc="db summed, queries=6", origin;dur=63
```

| Entry    | Meaning                                                                          |
| -------- | -------------------------------------------------------------------------------- |
| `ttfb`   | API time until the response headers were written                                 |
| `db`     | Durations of the queries finished by then, summed. Not wall time: they overlap   |
| `origin` | Added by the Cloudflare Worker: its wait for the origin, or for its cached entry |

- The header covers only work before the first byte. A streamed body is not in it.
- A response that went through the Worker's shared cache, including the request that filled it,
  carries only `origin`: the Worker drops the API's entries before storing. Signed-in
  requests and writes skip that cache and carry all three.
- Pages rendered on the server call the API from the web server, so those timings never reach the
  browser.

## Escalation

Escalate a confirmed regression with bounded, redacted evidence and the last
known-good deployment. Production diagnosis requires separate explicit
authorization. Do not alter application or retry policy from one timeout.

## Related references

- [Error handling](../overview/architecture/error-handling.md)
- [Valkey memory recovery](valkey-memory-recovery.md)
