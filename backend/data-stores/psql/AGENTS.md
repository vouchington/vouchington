# PostgreSQL

- Load skills: `vouchington-postgres`.
- Schema docs: [PostgreSQL index](../../../docs/development/postgresql/README.md).
- Start tables unsplit and reserve automatic monthly partitions for the owner-approved crawl tables in the [partitioning strategy](../../../docs/overview/architecture/partitioning-strategy.md).
- Keep creators idempotent where possible. Hardcoded UUIDs are UUIDv7 (version nibble `7`).
- Never add `DROP TABLE` migrations or online index-upgrade migrations. Declare FKs inline when the
  parent table already exists; use `ALTER TABLE ADD CONSTRAINT` only when it can't be inline (the
  parent is created later, or the tables form a cycle).
- Vote schema uses [`election-schema-config.mts`](config-driven/utils/election-schema-config.mts).

## Prelaunch storage

- The `postgres-no-add-column` exception list stays empty: fold a new column into its original
  creator.

## Relational storage

- [`relational-storage-catalog.mts`](../../../static-code-analysis/repo-file-policy/relational-storage-catalog.mts)
  records reviewed exceptions; remove stale entries. Two categories
  need no FK, each with plan review: opaque token/cursor/protocol ids with no owning row, and audit
  snapshot ids that outlive their source and never authorize.
- Every durable row has a retention owner and window; indefinite retention needs a cited legal
  duty. Community creator provenance survives account deletion through a retained user identity,
  separate from the active owner membership (deleting the owner transfers authority to an eligible
  moderator or archives the community).
- Use a child table for rows another table references, for rows that code reads, filters or changes
  one at a time, and for a list whose elements reference other rows (an FK per element, even when
  the list is replaced whole). A list of plain values that code always reads and replaces whole is
  one `jsonb` column on its owner. A field of one value, or any field code queries, is a typed
  column, never a jsonb path
  ([why](../../../docs/development/postgresql/README.md#child-tables-and-jsonb-lists)).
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
