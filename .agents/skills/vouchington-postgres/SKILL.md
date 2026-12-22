---
name: vouchington-postgres
description: Write or review Vouchington SQL - queries in services, transactions, replica routing, locks, views, and indexes. Use before adding or changing any query, index, or transaction, wherever the file lives.
---

# Vouchington PostgreSQL queries

Load `postgres-node-performance-tuning`, `postgres-schema-design`, `postgres-locking`, `postgres-partitioning-uuid-v7`, `postgresql-rules` first.

Schema and migration rules live in [`backend/data-stores/psql/AGENTS.md`](../../../backend/data-stores/psql/AGENTS.md).

## Connections and transactions

- Use `read()` (replica), `write()` (primary), and `beginTransaction()` from `@data-stores/psql`; services never own a pool. Read-after-write and locking reads use `write()` or the active transaction.
- Newly owned transactions use `await using` from `@vouchington/postgres`; `withTransactionOptions` only joins a client already in a transaction.
- Use `FOR NO KEY UPDATE` to serialize writers while allowing foreign-key inserts unless the transaction deletes the row, changes a key a foreign key can reference, or must block those inserts.
- Advisory locks are prohibited. See [Lock scope](../../../docs/development/postgresql/reference-transactions.md#lock-scope) for the local privacy fence and lock annotations.
- Refuse a staff grant with `MEMBERSHIP_GRANT_CONFLICT` while a membership is active or a covered grant still has time remaining after family coverage lapses.
- Use `users` as the default aggregate root for privacy, legal, and irreversible-side-effect races. For copyright legal races, use the `copyright_notices` row for a case and the `copyright_notice_email_intakes` row for an email that has yet to be linked to a case.
- A writer-side reconciliation on an identity-backed lookup table uses `MERGE` or a conditional write.

## Query shape

- EXPLAIN scenarios run the service function or its exported statement, never a hand-written copy.
- Write one statement, never a copy per table, family, or optional predicate so that no-mistakes can resolve it. Pick identifiers from a closed constant list. When the analyzer cannot follow the statement, record the exception with its reason and file the gap in `no-mistakes`.
- Use `pgvector.toSql()` for vector parameters. Query partition parents except for operator maintenance and bounded DEFAULT retention, and constrain the partition key ([pruning](../../../docs/overview/architecture/partition-pruning-hints.md)).
- Time windows compare the raw `id` against `getMinUUIDv7ForDate` bounds.
- Vector search is the `ratchet-backend:list-reads` exception: it may bound its candidates with an HNSW k-nearest prefix (`ORDER BY embedding <=> query LIMIT k`), with `k` a `DynamicConfig` field that has a hard maximum, gated by an explain-analyze scenario (this is how vector search is bounded, not a filtered pool of the listed entity). No new write caps.
- Cap filter terms (for example `#slug` terms per query, ANDed, same validation error in REST and MCP). Do not cap product data (aliases per topic) to make a query cheap. Each cap is a `DynamicConfig` field.
- An enforced best-effort admission cap qualifies for `columnBounds` when it applies to each value of the named column. Record its DynamicConfig field and hard maximum.
- A stored, indexed per-row score such as the post hot score stays an index walk.
- Read `view_*` only by key: pick ids from indexed base tables, then read the view by those ids; never filter, sort, page, or count on view columns. Nest user data via a scalar subquery to `view_embedded_users`, never `LEFT JOIN view_users_public`. Views never expose hashes, embeddings, or search vectors. Write managed views as `CREATE OR REPLACE VIEW name AS SELECT ...;` without outer parentheses; drop a replaced materialized view first.
- Direct topic reads preserve both active-topic filters. Reference readers keep the deletion filter; omit the merge filter only when the merge repoints or removes that reference. History and authorization checks keep it.
- Elections are parent-identified tallies (`election.id === parent.id`); reference the parent. Aggregate/STORED numeric filters match SQL types; reuse [`buildVoteScoreFilters`](../../../backend/services/entity-relations/vote-score-filters.mts).

## Indexes

- Prefix autocomplete uses a `COLLATE "C"` btree index with `COLLATE "C"` range bounds, `ORDER BY`, and keyset cursor. EXPLAIN reports the index, bounds, and `noSort: true` expectations as advisories. `text_pattern_ops` serves neither `ORDER BY` nor `ILIKE`.
- Recheck an index change's dependent queries with the [EXPLAIN ANALYZE harness](../../../docs/prompts/scheduled/postgresql-explain-analyze.md) and add or update scenarios and plan gates under `backend/scripts/explain-analyze/`.
