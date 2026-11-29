---
name: vouchington-postgres
description: Write or review Vouchington SQL - queries in services, transactions, replica routing, locks, views, and indexes. Use before adding or changing any query, index, or transaction, wherever the file lives.
---

# Vouchington PostgreSQL queries

Load `postgres-node-performance-tuning`, `postgres-schema-design`, `postgres-locking`, `postgres-partitioning-uuid-v7`, `postgresql-rules` first.

Schema and migration rules live in [`backend/data-stores/psql/AGENTS.md`](../../../backend/data-stores/psql/AGENTS.md).

## Connections and transactions

- Use `read()` (replica), `write()` (primary), and `beginTransaction()` from `@data-stores/psql`; services never own a pool. Read-after-write and locking reads use `write()` or the active transaction.
- Newly owned transactions use `await using` from `@vouchington/postgres`; `withTransactionOptions` only joins a client already in a transaction. Joining or opening on a **borrowed** client needs the live `SAVEPOINT`/`RELEASE SAVEPOINT` probe (`25P01` means idle; rethrow anything else, including `25P02`) through raw `client.query`. Never swap it for `getTransactionStatus()`, and never patch `pg` ([why](../../../docs/development/postgresql/reference-transactions.md)).
- Locking follows `ratchet-backend:postgres-locking`. A membership-grant cap counts committed grants; return a conflict only when an activation or effective-membership uniqueness invariant rejects a write.
- The aggregate root for privacy, legal, and irreversible-side-effect races (user deletion, legal holds, external deletes) is `users`. Write skew that must hold (an administrator keeping MFA) runs the guard read and the write in one SERIALIZABLE transaction and returns 409 on `40001`, with no retry.
- After relaxing a single-row assumption, audit stale `LIMIT 1` sites.
- A writer-side reconciliation on an identity-backed lookup table uses `MERGE` or an advisory lock plus a primary re-check.

## Query shape

- Query UUIDv7 `id`, never `created_at`; annotate queries with `/* functionName */`, use cursors instead of `OFFSET`, and use `pgvector.toSql()`. Query partition parents except for operator maintenance and bounded DEFAULT retention, and constrain the partition key ([pruning](../../../docs/overview/architecture/partition-pruning-hints.md)). Partition by the dominant access key; `RANGE(id)` only when every hot reader carries an id or time bound.
- Time windows compare the raw `id` against `getMinUUIDv7ForDate` bounds.
- A failed benchmark gate sends you to the simpler query first; never widen a gate. Quote owner decisions verbatim in issues and PRs.
- List reads follow `ratchet-backend:list-reads`. Vector search is the exception: it may bound its candidates with an HNSW k-nearest prefix (`ORDER BY embedding <=> query LIMIT k`), with `k` a `DynamicConfig` field that has a hard maximum, gated by an explain-analyze scenario (this is how vector search is bounded, not a filtered pool of the listed entity). No new write caps.
- Cap filter terms (for example `#slug` terms per query, ANDed, same validation error in REST and MCP). Do not cap product data (aliases per topic) to make a query cheap. Each cap is a `DynamicConfig` field.
- An enforced best-effort admission cap qualifies for `columnBounds` when it applies to each value of the named column. Record its DynamicConfig field and hard maximum. See [statement bounds](../../../docs/development/postgresql/README.md#statement-bounds).
- Counts: displayed counts are capped counts (`LIMIT cap + 1` plus a `capped` flag). Non-personalized trending lists are materialized views over a bounded window with an explain-analyze scenario; personalized variants query the view and join live eligibility (deleted, removed, hidden, disabled). A stored, indexed per-row score such as the post hot score stays an index walk. A ranking by an unbounded count is a materialized view indexed `(count DESC, id DESC)` refreshed on a schedule, never a counter column. No periodic recount.
- Read `view_*` only by key: pick ids from indexed base tables, then read the view by those ids; never filter, sort, page, or count on view columns. Pull-up needs a flat `SELECT` with no top-level `WITH` and no plain `UNION` (`UNION ALL` is fine); otherwise the view is an unindexed subplan per outer row. Restrict correlated views at every nesting level: candidate-bind (indexed subselect, `UNION ALL` sources, join to base table and eligibility view in one scope) with the shared builders in [`@modules/feed-query-builders`](../../../docs/overview/architecture/backend/README.md). A scalar subquery with `LIMIT 1` is never hashed; an `EXISTS` over an eligibility view inside `OR` can be. Nest user data via a scalar subquery to `view_embedded_users`, never `LEFT JOIN view_users_public`. Views never expose hashes, embeddings, or search vectors. Write managed views as `CREATE OR REPLACE VIEW name AS SELECT ...;` without outer parentheses (Squawk); a replaced materialized view is dropped first with `squawk-ignore ban-drop-view`.
- Direct topic reads preserve both active-topic filters. Reference readers keep the deletion filter; omit the merge filter only when the merge repoints or removes that reference. History and authorization checks keep it.
- Retained identities (ids kept after a delete) never authorize the deleted entity.
- Elections are parent-identified tallies (`election.id === parent.id`); reference the parent. Aggregate/STORED numeric filters match SQL types; reuse [`buildVoteScoreFilters`](../../../backend/services/entity-relations/vote-score-filters.mts).

## Indexes

- Prefix autocomplete uses a `COLLATE "C"` btree index with `COLLATE "C"` range bounds, `ORDER BY`, and keyset cursor, gated on the index, bounds, and `noSort: true`; `text_pattern_ops` serves neither `ORDER BY` nor `ILIKE`.
- Recheck an index change's dependent queries with the [EXPLAIN ANALYZE harness](../../../docs/prompts/scheduled/postgresql-explain-analyze.md) and add or update scenarios and plan gates under `backend/scripts/explain-analyze/`. Keep a measured index fix in the query's PR with before/after plans.
