# PostgreSQL Partition Pruning Hints

The [partitioning strategy](partitioning-strategy.md) explains when to partition; runtime partition
policy lives in `schema-growth-registry.mts`. This page only defines query-writing and verification rules.

## Query Rules

- A pruning predicate must constrain the partition key of the table being scanned. A bound on a
  joined table is not a hint for the other relation.
- UUIDv7 IDs are time ordered. Use valid ownership/order invariants to add bounds such as
  `child.post_id = parent.id`; never infer an order the schema does not guarantee.
- Post descendants may use `id > parent_post_id` or `id > root_post_id`. Post-keyed children and post-subject
  relations prune through equality on `post_id` or `subject_id`.
- `rss_feed_crawls` may combine `rss_feed_id = $1` with `id > $1` because a crawl follows its feed.
- Fat-table `rss_feed_items` reads should bound `rss_feed_items.id`; listing cursors already do so.
  The `<=>` vector-similarity readers intentionally cannot prune by `id` and will probe every HNSW
  graph once explicit range children exist. Re-evaluate those plans before attaching ranges; the
  default-only launch layout keeps one graph.
- `crawl_chunks` must constrain `crawl_id` whenever `crawls.id` is already known or bounded.
- Entity-relation votes select the concrete vote parent and constrain `entity_relation_id` for
  RANGE pruning. Cross-family readers use the generated union view; ordinary votes constrain
  their configured target column.
- Voter-only deletion/export has no target key and intentionally scans each range. Preserve the
  per-child `user_id` indexes and keep explicit partition counts modest.

## Plan Verification

Use at least two explicit ranges plus the default so a plan can demonstrate actual pruning. Check
both forced custom and generic prepared plans; a literal-only plan does not prove parameterized
production behavior.

## Related

- [Partitioning Strategy](partitioning-strategy.md)
- [Database Rules](../../../backend/data-stores/psql/AGENTS.md)
