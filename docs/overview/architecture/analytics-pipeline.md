# Analytics Pipeline

Application code emits typed events to local JSONL files or Firehose for S3 Tables. Emission can also be disabled. Tests read local files directly. Landing-page dashboards read cached Athena results computed by a worker. With `athena_enabled` off, dashboards return ready zeros in every environment.

Scheduled PostgreSQL maintenance must start from captured telemetry, not source-code guessing; when
the operational tables are absent or empty there is no actionable signal and the run stops.

## Infrastructure and landing-page visit metrics

The admin growth metrics read PostgreSQL only. They do not include crawler, queue, cache or AI-call
volumes, or landing-page visit counts, which come from the analytics tables. `infrastructure`,
`network_effects.landing_page_visits` and `network_effects.signup_visit_ratio` stay in the response
as fixed deprecated fallbacks for released native clients ([parity matrix](../../requirements/CLIENT-PARITY-MATRIX.md)).

## MCP tool calls

One HTTP request can carry several MCP messages, so the request-level usage row cannot name the tool,
the merged-tool option, or how that call settled. Per-call analytics records those closed dimensions
so tool consolidation and description work can be measured. A notification-shaped `tools/call` is not
a call the server runs, so it is absent. The audit log stays the security record; this stream is the
product record of the same settled outcome, without arguments, results, or free text.
