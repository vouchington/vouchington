# Analytics Pipeline

Local-first analytics: application code emits typed events, a backend selected at call time
(disabled, local JSONL, or Firehose to S3 Tables) buffers and writes them, and local files are
queried with DuckDB. Only the local backend is queryable through `query()`.

Scheduled PostgreSQL maintenance must start from captured telemetry, not source-code guessing; when
the operational tables are absent or empty there is no actionable signal and the run stops.

## Infrastructure and landing-page visit metrics

The admin growth metrics read PostgreSQL only. Crawler, queue, cache and AI-call volumes and
landing-page visit counts come from the analytics tables, so they are charted in the Grafana
analytics dashboard over Athena, not in the app or its admin endpoint.

## MCP tool calls

One HTTP request can carry several MCP messages, so the request-level usage row cannot name the tool,
the merged-tool option, or how that call settled. Per-call analytics records those closed dimensions
so tool consolidation and description work can be measured. A notification-shaped `tools/call` is not
a call the server runs, so it is absent. The audit log stays the security record; this stream is the
product record of the same settled outcome, without arguments, results, or free text.
