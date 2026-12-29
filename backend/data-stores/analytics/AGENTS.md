# Analytics data store

- Call `emit()` directly only when defining `@services/analytics` wrappers or data-store integrations.
- Preserve module-load graceful-shutdown registration and daily retention for local JSONL and Firehose Iceberg tables.
- Keep both backends' UTC cutoffs in retention.mts, including 90 days for contribution_admission and 365 days for landing page views and clicks versus 30 for other or missing page kinds.
- Keep data-retention-config.athena_cleanup_enabled off until explicitly enabled per environment. Athena DELETE requires validated DATE literals because it lacks execution parameters.
