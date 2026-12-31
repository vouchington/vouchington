# Analytics Pipeline

Application code emits typed events to local JSONL files or Firehose for S3 Tables. Emission can also be disabled. Tests read local files directly. Landing-page dashboards read cached Athena results computed by a worker. With `athena_enabled` off, dashboards return ready zeros in every environment.

Scheduled PostgreSQL maintenance must start from captured telemetry, not source-code guessing; when
the operational tables are absent or empty there is no actionable signal and the run stops.

## Reader events

The browser sends page views, clicks, interactions and list impressions together in batches. Each
event in a batch counts toward one [beacon limit](reference-rate-limiting-layer-4-per-route-rate-limiting-backend.md#thresholds),
applied separately per session and per IP address. When a batch exceeds it, the server drops the
whole batch, including page views, and those pages go missing from
[recently viewed](reference-tier-3-backend-valkey-cache.md#recently-viewed). Readers see no error.
Readers behind one address share its allowance, so a busy office can reach it when no single reader
would.

Dropped events are counted in the CloudWatch metric `EventsRateLimited`, namespace
`Voucha/Analytics`. No alarm watches it. If real readers are being dropped, raise
`route-rate-limit-config.anon_beacon`, which needs no deploy.

Impressions have no switch of their own. `ANALYTICS_BACKEND=disabled` stops writes to every analytics
table, not only reader events. To stop impressions alone, remove the browser sender
(`web/lib/api/client/reader-impression.ts`) and the `impression` write in
`backend/services/recently-viewed/ingest.mts`, then deploy. Tabs opened before the deploy keep
sending until they reload, but nothing is stored. Keep the `web_impression` retention entry so
stored rows still expire.

## Infrastructure and landing-page visit metrics

The admin growth metrics read PostgreSQL only. They do not include crawler, queue, cache or AI-call
volumes, or landing-page visit counts, which come from the analytics tables.

## MCP tool calls

One HTTP request can carry several MCP messages, so the request-level usage row cannot name the tool,
the merged-tool option, or how that call settled. Per-call analytics records those closed dimensions
so tool consolidation and description work can be measured. A notification-shaped `tools/call` is not
a call the server runs, so it is absent. The audit log stays the security record; this stream is the
product record of the same settled outcome, without arguments, results, or free text.
