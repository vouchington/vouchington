# PostgreSQL

- Load skills: `vouchington-postgres`, `postgres-schema-design`, `postgres-locking`, `postgres-partitioning-uuid-v7`, `postgresql-rules`.
- Schema docs: [PostgreSQL index](../../../docs/development/postgresql/README.md).
- Keep creators idempotent where possible. Hardcoded UUIDs are UUIDv7 (version nibble `7`).
- Never add `DROP TABLE` migrations. Fold new columns into their original creator; cross-file FKs
  use `ALTER TABLE ADD CONSTRAINT`.
- Fixed migrations and ledger inserts are transactional; never add online index-upgrade migrations.
- Vote schema uses [`election-schema-config.mts`](config-driven/utils/election-schema-config.mts).

## Prelaunch storage

- Prelaunch storage follows [One current contract](../../../AGENTS.md).
- The `postgres-no-add-column` exception list in `.no-mistakes/rules/policies.yml` is empty;
  adding an entry is not a fix.

## Relational storage

- JSON keeps data points, reviewed opaque provider documents, protocol payloads and replay
  envelopes; a data-point field that references an entity (a topic id) is an FK column.
- [`relational-storage-catalog.mts`](../../../static-code-analysis/repo-file-policy/relational-storage-catalog.mts)
  records reviewed exceptions; remove stale entries. A UUID array has no exception. Two categories
  need no FK, each with plan review: opaque token/cursor/protocol ids with no owning row, and audit
  snapshot ids that outlive their source and never authorize.
- Live references point at live tables. An entity that stays referenceable after deletion has its own
  retained-identity row; root reservation does not prove the live entity exists. Cleanup removes an
  owner only after its live row and every durable reference are gone. Every durable row has a
  retention owner and window; indefinite retention needs a cited legal duty. Community creator
  provenance survives account deletion through a retained user identity, separate from the active
  owner membership (deleting the owner transfers authority to an eligible moderator or archives the
  community).
- `__` in a table name is reserved for generated entity-relation tables. Subtype extensions
  (pk = parent id) are `<subtype>_<parent>s`; a 1:N child stays `<parent>_<thing>s`.
- Relations and their votes have one generated table per relation; after launch a new relation adds
  its enum value in its own migration first. Vote sorting uses `votes_score_sort`, vote filters use
  `votes_score_net`; the one formula-input exception is
  [crawl priority](views/2026-05-07-rss-feed-crawl-inputs.sql).
- Large tally recomputes follow the [elections queue timing](../../../docs/overview/architecture/queues/README.md).
- Materialized views require a unique key index, a ranking index matching the read order, and an
  [explain-analyze scenario](../../../docs/development/postgresql/explain-analyze/README.md)
  from `pg_get_viewdef`. Bound windowed views by an indexed ID range or time window. A ranking
  by an all-time count may aggregate whole tables on a scheduled concurrent refresh. The schedule
  bounds how often that aggregation runs. Read the snapshot by key or through its ranking index
  and join current eligibility from base tables.
