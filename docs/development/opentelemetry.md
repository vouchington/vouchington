# OpenTelemetry — Local Tracing

Distributed tracing for local development, designed to mirror the AWS deploy path with no app-code
changes at deploy time.

## Architecture

Apps emit vendor-neutral **OTLP** to an OTel Collector. Locally, the collector fans traces out to a
Jaeger all-in-one UI. On AWS, swap the same collector for ADOT (an ECS sidecar) with an `awsxray`
exporter and point `OTEL_EXPORTER_OTLP_ENDPOINT` at it; instrumentation is unchanged. Deployed logs
today are CloudWatch, not X-Ray; use
[Deployed Error Investigation](../operations/deployed-error-investigation.md).

## Runbook

1. `./dev/otel-up` starts the collector and Jaeger (UI at http://localhost:16686).
2. Export `OTEL_ENABLED=1`, `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318`,
   `OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf`, `OTEL_LOGS_EXPORTER=otlp`, and
   `OTEL_TRACES_SAMPLER=parentbased_always_on` (or put them in `~/voucha.env`), then restart
   `./dev/servers`. Its banner prints "OpenTelemetry: ENABLED".
3. A web-to-API request should show as one connected trace if W3C trace-context propagation works.
4. `./dev/otel-down` stops the stack. Unsetting `OTEL_ENABLED` makes all instrumentation a no-op.

Playwright preloads `dev/otel-register/register.mts` into the backend, lambda dev server, and standalone web
server when `OTEL_ENABLED=1`. Cloudflare Worker/workerd OTel is not wired.

## Sentry coexistence

`dev/otel-register/register.mts` (the `@opentelemetry/auto-instrumentations-node/register` hook) is the only
owner of the OTel TracerProvider and OTLP export. Sentry SDK v11 reports its spans natively, so it
registers no provider and adds no OTLP span processor.

- Staging and production use their configured HTTPS Sentry DSNs. Uncredentialed backend and
  Playwright shards use Sentry Local on runner loopback. Each shard reports a count and groups
  captured events by source, exception type and code location in the Actions job summary. Counts
  are informational. Backend projects that mock Sentry continue to exercise their mocks.
- Sentry Local uses a synthetic public DSN and disables Sentry tracing. The receiver's final
  ingest probe is excluded from the count. If startup or the probe fails, the summary reports
  that the count is unavailable.
- The web server sets `enableOpenTelemetrySetup: false` so `@sentry/nextjs` does not compete with
  the hook for the global provider.
- Spans created with `Sentry.startSpan*` are not exported over OTLP.
