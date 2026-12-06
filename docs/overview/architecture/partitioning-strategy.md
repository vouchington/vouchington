# PostgreSQL Partitioning Strategy

This is the decision record for PostgreSQL table growth. The per-table partition and
unbounded-table policies, with their rationale and reconsideration triggers, live in
[`schema-growth-registry.mts`](../../../backend/data-stores/psql/schema-growth-registry.mts).

## Policy

- Internal row, entity, and event IDs are UUIDv7. Natural/provider keys and the small static
  identity lookups are documented exceptions in the registry.
- Use `RANGE` on the UUIDv7 row or owning-parent key. HASH partitioning is forbidden.
- Tables that use operator-managed partition retirement start with one `DEFAULT` child. Add explicit
  aligned ranges on demand, then retire only ranges wholly outside the retention window. Classifier
  decision results use the batch UUIDv7 key so replay and reports remain time scoped.
- Tables without retention also start with one `DEFAULT` child. Add explicit aligned ranges once
  measured planner/write pressure or growth warrants it.
- Monthly children are retired by `cleanupPartitions`. Explicit UUIDv7 ranges may also be
  retired when their table owner declares a minimum retention window and the drop guard proves
  that the whole range is old enough. A default child has no upper bound and cannot be dropped.
- Revision history retirement takes its referenced-table and history locks without waiting, so an
  active writer cannot form a lock cycle with foreign-key teardown. Contention leaves the child
  intact for a later sweep.
- The anonymous `reporting_source_day_events` ledger has age-based retention, no DEFAULT, and
  no foreign keys. Its monthly retirement checks the range and uses standalone
  `DETACH PARTITION CONCURRENTLY`, so writes to other months can proceed. A pending detach hides
  the old month from new parent reads. The next sweep uses `FINALIZE` if detach was interrupted.
  A retirement marker on the child lets the sweep find and drop it if detach committed but drop
  did not. Tables with preservation or erasure requirements, and tables whose outgoing foreign
  keys can block other writers during teardown, retain transactional retirement.
- A hold keeps a past-retention child whole, except that tables whose INSERT triggers leave a
  historical row unchanged are rebuilt around the rows a hold protects. A child stays whole when
  its hold protects more rows than the configured cap, or while the rebuild switch is off
  (`partition-cleanup-config.mts`), so unprotected rows in it are not retired. Post clearance and
  community post review history stay whole under a hold: their INSERT triggers reproject the post
  author and transparency community from the current post, which would rewrite a held row.
- AI usage retention uses the same monthly job and rebuild path. It folds only the rows leaving
  the parent into the community and global cost totals, within the same transaction as retirement.
  An unexpired response key keeps its usage row. The rebuild saves those keys with their original
  IDs, clears references before detach, and restores the saved keys after their usage rows return.
  Scheduled cleanup can rebuild replay-protected AI usage months. Manual cleanup leaves them attached.
  The same rebuild switch and protected-row cap apply. The work per retirement is one usage month.
  A two-second PostgreSQL transaction timeout bounds the lock window. A timeout rolls back the
  fold and any rebuild, leaving the original child and keys for a later maintenance run.
- An unpartitioned table classified as unbounded must record both its rationale and the condition
  that would trigger reconsideration.

```mermaid
flowchart LR
  A[Growth review] --> B{Retention?}
  B -->|Yes| C{Scheduled monthly lifecycle?}
  C -->|Yes| G[Monthly UUIDv7 RANGE]
  C -->|No| E[UUIDv7 RANGE with DEFAULT]
  B -->|No| D{Large or measured pressure?}
  D -->|Yes| E[UUIDv7 RANGE with DEFAULT]
  D -->|No| F[Unpartitioned with trigger]
```

## Partition drop or sweep

Whole-range age retirement is unsuitable for
[`moderation_appeal_resolution_runs`](https://github.com/vouchington/vouchington/pull/5884) and
[review-dispute resolution runs](https://github.com/vouchington/vouchington/pull/5783): references
to a latest requested or draft-producing run can remain in any age range, so dropping a range
would discard a result still in use.

When enabling partition retirement for another parent, check inbound keys against the cleanup
and the point at which producers can create references. The schema guard checks ordinary-table
references against the effective retirement policy and rejects unused retained exceptions.
[Schema guard](../../../backend/data-stores/psql/__tests__/schema-partition-foreign-keys.test.mts)

## Operating Explicit Ranges

A populated default overlaps every prospective range. Create a standalone matching table, move the
range out of the default, validate range and default-exclusion `CHECK` constraints, then attach it.
Align bounds across tables joined by the same UUIDv7 parent key. Monitor defaults through the
partition-status API and `pg_total_relation_size()`.

Classifier results use a narrower operator path. An admin selects one UTC batch range; the worker
checks that every row in each result DEFAULT fits it under a fixed row budget and seals the existing
physical children as aligned explicit ranges in one transaction. Classifier range retirement is
operator initiated. An unfinished superseded run can become current again, so it also defers
retirement.

Export range creation seals the attempts range before deleting requests from the DEFAULT. A racing
attempt that lands after staging makes PostgreSQL reject the attach and roll back the operation.
The operator can retry with the attempt included. Export retirement repeats its terminal-age and
remaining-key checks on the detached children, so a delayed upload cannot lose its only cleanup
record when a range is dropped.

Partition operations rely on the relation locks PostgreSQL takes for the DDL and foreign keys.
A lock timeout aborts the transaction so an operator can retry or monthly maintenance can pick up
the missing partition on its next pass.
The scheduled monthly job owns independently retained monthly histories, including post-clearance
and community-publication transition history; classifier ranges remain operator initiated.
Current post clearance facts live on the post, so expiry never removes a live decision. The
partition guard checks open account preservation holds against the transition's immutable author;
a live post alone does not defer history retirement.

Classifier run identities are a deduplication cache, while requests and usage are durable records.
Request settlement and billed cost survive cache eviction without allowing the deleted subject to
be replayed or authorized.

## Related

- [Partition Pruning Hints](partition-pruning-hints.md)
- [Database Rules](../../../backend/data-stores/psql/AGENTS.md)
- [RSS feed crawling](../../requirements/content/RSS-FEED-CRAWLING.md)
- [PostgreSQL schema-growth prompt](../../prompts/scheduled/postgresql-schema-growth.md) — recurring schema-growth classification audit against this policy.
