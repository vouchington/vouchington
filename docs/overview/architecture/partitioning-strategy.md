# PostgreSQL Partitioning Strategy

This is the decision record for PostgreSQL table growth. The per-table split thresholds,
partition declarations, and unbounded-table policies live in
[`schema-growth-registry.mts`](../../../backend/data-stores/psql/schema-growth-registry.mts).

## Policy

- Schedule monthly partition creation only for `crawls`, `crawl_chunks`, and `rss_feed_crawls`.
  Most of their rows expire within 30 days, and none are subject to holds. Create their ranges
  ahead of writes and drop whole ranges past retention. Adding a table to this list requires the
  owner's approval.
- Crawl monthly retirement avoids holding `ACCESS EXCLUSIVE` across bulk cleanup. `crawl_chunks`
  and `crawls` check their in-flight guards unlocked, drain inbound foreign-key references in
  bounded completion-guarded batches ahead of the final locked transaction (deferring with
  `cleanup-pending` until drained), and bound the final guarded `DETACH`/`DROP` with `lock_timeout`
  (`lock-contention` on contention). `rss_feed_crawls` has no pre-detach cleanup and keeps
  `lock_timeout`-bounded transactional retirement because its outgoing foreign keys (`rss_feeds`,
  `urls`) and RSS feed hard-delete parent scans make concurrent detach unsafe.
- Start every other table unsplit. When its only unique key is its UUIDv7 key, use
  `PARTITION BY RANGE` on that key with one `DEFAULT` child. A later split can then use the
  existing parent. When a table needs another unique key, such as a provider event ID, use an
  ordinary table so PostgreSQL can enforce that key across all rows. If it reaches the split
  minimum, a migration can attach it as the `DEFAULT` of a new partitioned parent. Plan how to
  preserve the additional uniqueness before converting it.
- Base split decisions on measured table size. Use the registry's per-table thresholds for
  partitioned parents and its defaults for ordinary tables. The `minimumSplitRows` applies to
  everyone, including admins. Reaching `highWaterRows` calls for an alert and review. Add
  explicit, yearly-aligned UUIDv7 ranges when a split is warranted. Scheduled jobs for non-crawl
  tables may report growth and leave the split to an operator.
- Use UUIDv7 for internal row, entity, and event IDs. The registry documents natural and provider
  keys and small static identity lookups. Use `RANGE` partitioning on UUIDv7 keys. This allows
  time-bounded reads to prune partitions.
- Record why an unbounded table is unpartitioned and what would trigger reconsideration.

`runDataRetentionCleanup` owns non-crawl retention. Delete rows in bounded batches by ID range
using `id < min_uuidv7(cutoff)`. Apply `NOT EXISTS` for holds in the delete itself. Calculate the
exact cutoff from the table's retention rule. A split range wholly past retention can be dropped
when it contains no held rows and no live references prevent retirement. The batched row delete
remains the source of truth and handles rows that a range drop cannot reach, including those in
`DEFAULT`.

```mermaid
flowchart TD
  A[Choose a starting layout] --> B{Owner-approved crawl table?}
  B -->|Yes| C[Schedule monthly UUIDv7 ranges and retire expired ranges]
  B -->|No| D{UUIDv7 key is the only unique key?}
  D -->|Yes| E[UUIDv7 RANGE with one DEFAULT child]
  D -->|No| F[Ordinary table]
  E --> G[Use bounded row deletes for retention]
  F --> G
  G --> H{Table meets its registry split minimum?}
  H -->|No| I[Keep the table unsplit]
  H -->|Yes| J[Review measured growth and alert at the high-water mark]
  J --> K[If warranted, add explicit yearly UUIDv7 ranges]
```

## Audit history row retention

Membership changes, review-dispute changes, and multi-year fiscal payment ledgers (7-year
membership operations, reversal cases, refund attributions, and lineage bindings; 8-year Stripe
events) retire through bounded monthly row sweeps on the `data-retention-cleanup-monthly` schedule,
with bounded in-run retries when a page hits PostgreSQL lock contention. Membership changes use a
regular table to enforce provider event uniqueness, with a cutoff seven years after the end of the
change's UTC calendar year. Review-dispute changes start with one DEFAULT partition. The configured
36-month default, legal holds, and the six-month complaint-access window after disposition govern
expiry. Both audit history sweeps use the existing account fence to order each batch against hold
placement before checking for open holds in the delete.

Whole-range age retirement is unsuitable for
[`moderation_appeal_resolution_runs`](https://github.com/vouchington/vouchington/pull/5884) and
[review-dispute resolution runs](https://github.com/vouchington/vouchington/pull/5783): references
to a latest requested or draft-producing run can remain in any age range, so dropping a range
would discard a result still in use.

When enabling partition retirement for another parent, check inbound keys against the cleanup
and the point at which producers can create references. The schema guard checks inbound
references from ordinary tables and monthly-table partitioned children against the effective
retirement policy, verifies drain metadata, and rejects unused retained exceptions.
[Schema guard](../../../backend/data-stores/psql/__tests__/schema-partition-foreign-keys.test.mts)

## Content history row retention

Post revisions and clearance and community-review history expire after 72 months. Topic revisions
expire after 12 months. These sweeps run on the monthly `data-retention-cleanup-monthly` schedule
with bounded in-run lock-contention retries, preserving clearance and community-review changes for
post authors under an open legal hold. Both tables stamp the author when a change is written.
Current clearance remains on the post, and deleting clearance history clears the optional training
feedback pointer through its foreign key.

## Operational history row retention

Operational histories start with one DEFAULT child and retire through bounded daily row sweeps.
AI usage retains its configured 180-day default. The delete folds the rows it returns into the UTC community and global
cost rollups in the same statement. MCP audit retains its configured 333-day default and active
actor holds. Reporting events keep their 370-day window. Referral attributions retain the existing rule that a UTC month becomes eligible 30 days after it ends.

## Operating Explicit Ranges

A populated default overlaps every prospective range. Create a standalone matching table, move the
range out of the default, validate range and default-exclusion `CHECK` constraints, then attach it.
Align bounds across tables joined by the same UUIDv7 parent key. Monitor defaults through the
partition-status API and `pg_total_relation_size()`.

For a DEFAULT-only classifier or export family, **Split future writes** takes the largest
indexed UUIDv7 key across all aligned parents, adds the configured margin and rounds up to
midnight UTC. The range length comes from `postgresql.partitionFirstSplitRangeDays`.
Old rows stay in DEFAULT. Each parent must meet its registry minimum at start and attach.

The PostgreSQL queue installs matching unvalidated upper checks together. Their names record
the UTC range and deadline. Each validation job scans one DEFAULT under its own statement
budget. Replay reads `pg_constraint.convalidated` to resume. The final job attaches empty
children in foreign-key order and removes the checks in the same transaction. A delayed job
and daily cleanup both check the deadline. On expiry they release the checks and request a
fresh maximum. The release job carries the marker name so a crash after DROP can replay
the restart. A validation timeout immediately replaces the restrictive check with a harmless
status marker. It appears as `validate_timeout` until deadline cleanup and
requires manual readmission. Set the safety interval below the margin and leave enough time
for queue delays and lock contention. If the maximum is too old for a future deadline, no
check is installed.

Start a first split only after every PostgreSQL worker runs the split-aware release. Before
rolling back those workers, stop admissions and complete or release pending checks on all
aligned parents. Rolling back the application does not roll back committed DDL.

For explicit dates, classifier results use a narrower operator path. An admin selects one UTC batch range; the worker
checks that every row in each result DEFAULT fits it under a fixed row budget and seals the existing
physical children as aligned explicit ranges in one transaction. Classifier range retirement is
operator initiated. An unfinished superseded run can become current again, so it also defers
retirement.

Export range creation seals the attempts range before deleting requests from the DEFAULT. A racing
attempt that lands after staging makes PostgreSQL reject the attach and roll back the operation.
The operator can retry with the attempt included. Export retirement repeats its terminal-age and
remaining-key checks on the detached children, so a delayed upload cannot lose its only cleanup
record when a range is dropped.

Partition operations rely on the relation locks PostgreSQL takes for DDL and foreign keys.
A lock timeout aborts the transaction so an operator can retry or scheduled crawl maintenance can
pick up a missing range on its next pass.

Classifier run identities are a deduplication cache, while requests and usage are durable records.
Request settlement and billed cost survive cache eviction without allowing the deleted subject to
be replayed or authorized.

## Related

- [Partition Pruning Hints](partition-pruning-hints.md)
- [Database Rules](../../../backend/data-stores/psql/AGENTS.md)
- [RSS feed crawling](../../requirements/content/RSS-FEED-CRAWLING.md)
- [PostgreSQL schema-growth prompt](../../prompts/scheduled/postgresql-schema-growth.md) — recurring schema-growth classification audit against this policy.
