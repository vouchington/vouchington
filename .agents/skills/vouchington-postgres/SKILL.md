---
name: vouchington-postgres
description: Write or review Vouchington SQL - queries in services, transactions, replica routing, locks, views, and indexes. Use before adding or changing any query, index, or transaction, wherever the file lives.
---

# Vouchington PostgreSQL queries

Load `postgres-node-performance-tuning`, `postgres-schema-design`, `postgres-locking`, `postgres-partitioning-uuid-v7`, `postgresql-rules` first.

Schema and migration rules live in [`backend/data-stores/psql/AGENTS.md`](../../../backend/data-stores/psql/AGENTS.md).

## Connections and transactions

- Use `read()` (replica), `write()` (primary), and `beginTransaction()` from `@data-stores/psql`; services never own a pool. Read-after-write and locking reads use `write()` or the active transaction.
- Newly owned transactions use `await using` from `@vouchington/postgres`; `withTransactionOptions` only joins a client already in a transaction. A **borrowed** client is probed with raw `client.query` `SAVEPOINT`, never `getTransactionStatus()` ([probe rules](../../../docs/development/postgresql/reference-transactions.md)).
- Locking follows `ratchet-backend:postgres-locking`. A membership-grant cap counts committed grants; return a conflict only when an activation or effective-membership uniqueness invariant rejects a write.
- The aggregate root for privacy, legal, and irreversible-side-effect races is `users`.
- After relaxing a single-row assumption, audit stale `LIMIT 1` sites.
- A writer-side reconciliation on an identity-backed lookup table uses `MERGE` or an advisory lock plus a primary re-check.

## Query shape

- Use `pgvector.toSql()` for vector parameters. Query partition parents except for operator maintenance and bounded DEFAULT retention, and constrain the partition key ([pruning](../../../docs/overview/architecture/partition-pruning-hints.md)).
- Time windows compare the raw `id` against `getMinUUIDv7ForDate` bounds.
- Never widen an explain-analyze gate to pass a failing query.
- List reads follow `ratchet-backend:list-reads`. Vector search is the exception: it may bound its candidates with an HNSW k-nearest prefix (`ORDER BY embedding <=> query LIMIT k`), with `k` a `DynamicConfig` field that has a hard maximum, gated by an explain-analyze scenario (this is how vector search is bounded, not a filtered pool of the listed entity). No new write caps.
- Cap filter terms (for example `#slug` terms per query, ANDed, same validation error in REST and MCP). Do not cap product data (aliases per topic) to make a query cheap. Each cap is a `DynamicConfig` field.
- An enforced best-effort admission cap qualifies for `columnBounds` when it applies to each value of the named column. Record its DynamicConfig field and hard maximum. See [statement bounds](../../../docs/development/postgresql/README.md#statement-bounds).
- A stored, indexed per-row score such as the post hot score stays an index walk.
- Read `view_*` only by key: pick ids from indexed base tables, then read the view by those ids; never filter, sort, page, or count on view columns. Pull-up needs a flat `SELECT` with no top-level `WITH` and no plain `UNION` (`UNION ALL` is fine); otherwise the view is an unindexed subplan per outer row. Restrict correlated views at every nesting level: candidate-bind (indexed subselect, `UNION ALL` sources, join to base table and eligibility view in one scope) with the shared builders in [`@modules/feed-query-builders`](../../../docs/overview/architecture/backend/README.md). A scalar subquery with `LIMIT 1` is never hashed; an `EXISTS` over an eligibility view inside `OR` can be. Nest user data via a scalar subquery to `view_embedded_users`, never `LEFT JOIN view_users_public`. Views never expose hashes, embeddings, or search vectors. Write managed views as `CREATE OR REPLACE VIEW name AS SELECT ...;` without outer parentheses; drop a replaced materialized view first.
- Direct topic reads preserve both active-topic filters. Reference readers keep the deletion filter; omit the merge filter only when the merge repoints or removes that reference. History and authorization checks keep it.
- Elections are parent-identified tallies (`election.id === parent.id`); reference the parent. Aggregate/STORED numeric filters match SQL types; reuse [`buildVoteScoreFilters`](../../../backend/services/entity-relations/vote-score-filters.mts).

## Indexes

- Prefix autocomplete uses a `COLLATE "C"` btree index with `COLLATE "C"` range bounds, `ORDER BY`, and keyset cursor, gated on the index, bounds, and `noSort: true`; `text_pattern_ops` serves neither `ORDER BY` nor `ILIKE`.
- Recheck an index change's dependent queries with the [EXPLAIN ANALYZE harness](../../../docs/prompts/scheduled/postgresql-explain-analyze.md) and add or update scenarios and plan gates under `backend/scripts/explain-analyze/`.
