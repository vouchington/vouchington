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

Deployed services write redacted errors to the console even when Sentry is enabled. Lines written
by the [structured logger](../../ts-shared/utils/logger.mts) are one JSON object with `timestamp`,
`level`, `message` and fields, so Logs Insights can filter on them, for example
`filter event = "error_reported"`. Other lines are still free text. In JSON lines, an error's
projection is under `err`.
For platform eval rejections, correlate the job and provider request IDs with the bounded provider explanation when available.

Error monitoring is optional. Missing or invalid monitoring configuration
disables telemetry without blocking the application; investigate through the
remaining approved signals. Stop on denied access, an environment mismatch, or
an action that would mutate data or infrastructure.

## Slow API requests

The API writes one JSON record with `event` `slow_api_request` for each request that took one
second or more, measured until the response closed
([`slow-request-log.mts`](../../backend/api/context/slow-request-log.mts)). Event streams are not
logged.

```json
{
  "timestamp": "2027-01-01T18:04:11.201Z",
  "level": "info",
  "message": "Slow API request",
  "event": "slow_api_request",
  "method": "GET",
  "route": "/api/v1/feeds/rss_feed_items/:feed_type",
  "status": 200,
  "client_aborted": false,
  "total_ms": 2140,
  "first_byte_ms": 310,
  "queries": 41,
  "summed_query_ms": 3900,
  "slowest_queries": [
    { "name": "getRssFeedItemFeedIds", "count": 1, "summed_ms": 1200 },
    { "name": "getRssFeedItemsByIdBatch", "count": 2, "summed_ms": 640 }
  ]
}
```

| Field             | Meaning                                                                         |
| ----------------- | ------------------------------------------------------------------------------- |
| `method`          | Request method                                                                  |
| `route`           | Registered pattern, or `unmatched`; never the path or query string              |
| `status`          | Response status, or `null` when no headers were sent                            |
| `client_aborted`  | `true` when the response closed before it was fully written                     |
| `total_ms`        | Time until the response closed                                                  |
| `first_byte_ms`   | Time until the response headers were written, or `null`                         |
| `queries`         | Number of queries                                                               |
| `summed_query_ms` | Queries overlap, so this is not wall time and can exceed `total_ms`             |
| `slowest_queries` | Up to five query annotations as `name`, `count`, `summed_ms`, largest sum first |

The slowest routes, in Logs Insights on the API log group:

```text
filter event = "slow_api_request"
| stats count(*) as requests, pct(total_ms, 95) as p95_ms, max(total_ms) as max_ms by method, route
| sort p95_ms desc
```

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
