# Analytics Pipeline

Application code emits typed events to local JSONL files or Firehose for S3 Tables. Emission can also be disabled. Tests read local files directly. Landing-page dashboards read cached Athena results computed by a worker. With `athena_enabled` off, dashboards return ready zeros in every environment.

Scheduled PostgreSQL maintenance must start from captured telemetry, not source-code guessing; when
the operational tables are absent or empty there is no actionable signal and the run stops.

## Table ownership

The app owns each table's columns. A definition sits beside its record type in
`backend/data-stores/analytics`, and `tsc` fails when the two differ. A definition may list a known
difference; `tsc` also fails once that difference is gone. Infrastructure owns the table bucket, the
namespace, permissions and the Firehose streams, and still manages the tables that exist today.

The one-off deploy migration task creates missing tables, partitioned by `event_date`, and adds
missing optional columns to existing ones. It does this after the PostgreSQL migrations succeed and
when `ANALYTICS_TABLE_BUCKET_ARN` is set. API and worker startup never do. It never drops a table or
a column. Any other column difference leaves that table unchanged, is logged and fails the task; so
does any other error in this step, although the PostgreSQL migrations have already applied. A
missing partition is only logged.

A new column must be optional: existing rows keep their data and hold null in it. Never add a column
by changing the schema of a table in infrastructure code, because the AWS provider replaces the
table and deletes its rows.

Infrastructure sets encryption, compaction and snapshot retention on each table it manages. A table
the app creates gets none of them, so where `ANALYTICS_TABLE_BUCKET_ARN` is set, the migration task's
role can add columns but cannot create a table
([#11362](https://github.com/vouchington/vouchington/issues/11362)). A definition released there
before its table exists fails the deploy. No other task should have that role, and it cannot write to
Firehose, so the task runs with `ANALYTICS_BACKEND=disabled`.

To add a table:

1. Create the table, its permissions and its Firehose stream in infrastructure. The OpenTofu resource
   cannot set a partition, so the table has none.
2. Add the record type and definition.
3. Deploy the code that writes to it.

## Reader events

The browser sends page views, clicks, interactions and list impressions together in batches. Each
event in a batch counts toward one [beacon limit](reference-rate-limiting-layer-4-per-route-rate-limiting-backend.md#thresholds),
applied separately per session and per IP address. When a batch exceeds it, the server drops the
whole batch, including page views, and those pages go missing from
[recently viewed](reference-tier-3-backend-valkey-cache.md#recently-viewed). Readers see no error.
Readers behind one address share its allowance, so a busy office can reach it when no single reader
would.

The server adds `client`, `platform` and `app_version` to every reader event from the request's
[client headers](request-client-info.md), so the website and the apps share the same tables. They are
not part of the event body. The edge sets them for browser requests; the apps declare their own, so
treat them as telemetry, not proof. They are null on rows written before the columns existed, on
requests without valid client headers, and on requests without a verified device token, even when
their client headers are valid. Null rows can come from the website or the apps, so count null as
unknown, never as web.

To compare platforms:

```sql
SELECT
  COALESCE(platform, 'unknown') AS platform,
  COUNT(*) AS page_views,
  COUNT(DISTINCT session_id) AS sessions
FROM web_page_view
WHERE event_date >= current_date - INTERVAL '7' DAY
GROUP BY 1
ORDER BY page_views DESC
```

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
