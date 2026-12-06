# Pub/Sub Lifecycle

[Back to Valkey Data Store](README.md#related-checklists)

Pub/sub is a best-effort live notification layer. Durable state remains in Postgres, and reconnect
paths must recover from the source of truth rather than assume every message was delivered.
