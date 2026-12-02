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
- Post and topic revision history starts with monthly children at bootstrap. Current post state,
  topic content, and attribution belong to their owning rows, so retirement can remove every
  revision in an expired child.
  Scheduled cleanup traverses bounded catalog pages; ordered continuation jobs carry the last
  partition position and keep one reference date for the sweep.
  Revision history retirement takes its referenced-table and history locks without waiting, so an
  active writer cannot form a lock cycle with foreign-key teardown. Contention leaves the child
  intact for a later sweep.
- Every drop is checked in the backend against its declared window, open legal holds and
  unfinished work. A refusal leaves other eligible partitions available for retirement. The
  admin status preview caps row probes and marks unchecked children `check-pending`; cleanup
  always performs its own locked check before detach.
- Review dispute history, MCP call audit, and copyright history rebuild past-retention children
  around the rows under an active hold. Review dispute history also keeps rows of disputes still
  inside their complaint window. The transaction copies protected rows to a temporary table,
  retires the old child, loads a detached replacement, then attaches it under the same name and
  bounds. Loading before attachment avoids firing the parent's insert triggers on historical
  rows. The refusal and copy use the same hold predicates in `held-row-sources.mts`.
  The rebuild verifies the restored rows and the live case legal clock for copyright lifecycle
  events. A difference rolls back retirement, leaving the child whole for a later sweep.
  The child also stays whole above the `max_held_rows` cap or when `held_rebuild_enabled` is off.
  Once no hold remains the ordinary drop retires the child. Post clearance and community post
  review history continue to use whole-child refusal under a hold.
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

`web_push_endpoint_owners` is intentionally unpartitioned: its SHA-256 endpoint key is the global
serialization and uniqueness point across the user-partitioned `web_push_subscriptions` table.
`notification_push_intent_subscription_receipts` retains delivery outcomes by exact subscription
generation, rather than an endpoint-only key.

`session_referral_attributions` is append-only click history. Every click remains independently
visible in click logs and account exports until the attribution retention window retires its
monthly partition. Signup updates only the latest unconverted click; session credit preserves
the earliest click. User-linked clicks share the same finite retention window.

## Partition drop or sweep

See the canonical partition drop or sweep rule in the `ratchet-backend:postgres-partitioning-uuid-v7` skill.

Whole-range age retirement is unsuitable for
[`moderation_appeal_resolution_runs`](https://github.com/vouchington/vouchington/pull/5884) and
[review-dispute resolution runs](https://github.com/vouchington/vouchington/pull/5783): references
to a latest requested or draft-producing run can remain in any age range, so dropping a range
would discard a result still in use.

## Operating Explicit Ranges

A populated default overlaps every prospective range. Create a standalone matching table, move the
range out of the default, validate range and default-exclusion `CHECK` constraints, then attach it.
Align bounds across tables joined by the same UUIDv7 parent key. Monitor defaults through the
partition-status API and `pg_total_relation_size()`.

Classifier results use a narrower operator path. An admin selects one UTC batch range; the worker
checks that every row in each result DEFAULT fits it under a fixed row budget and seals the existing
physical children as aligned explicit ranges in one transaction. A new DEFAULT receives later
results. An oversized or mixed DEFAULT refuses the operation before DDL. Expired DEFAULT results
and candidate snapshots are pruned in bounded pages, so a missed sealing window cannot permanently
block later range creation. Candidate snapshots join the aligned range because their batch-scoped
configuration is part of the retained decision payload. Calls and batches remain ordinary tables;
their bounded cleanup follows the result and snapshot pages. Classifier
range retirement is operator initiated and checks the configured retention window and pending work
under the partition locks. Its batch and run checks use indexed existence probes, so a sealed range
can grow beyond the creation row budget and still retire. If a producer holds the batch or run
table, the retirement transaction refuses the operation without waiting on a reverse lock order.
The scheduled monthly job owns independently retained monthly histories, including post-clearance
and community-publication transition history; classifier ranges remain operator initiated.
Current post clearance facts live on the post, so expiry never removes a live decision. Before a
clearance partition is detached, cleanup clears a bounded page of nullable training-feedback links;
remaining links defer that partition to a later page. Moderation transparency reads its rollups and
its short raw analytics window, not expired transitions. Each transition captures the post author's
retained identity when present; authorless system posts keep a null author. The partition guard checks
open account preservation holds against that immutable author, including for a soft-deleted author or
post; a live post alone does not defer history retirement.

Classifier run identities are a deduplication cache, while requests and usage are durable records.
Prompt-backed cache entries become expendable after a newer prompt version is active; promptless
entries follow their run payload's lifetime. Deleting a real subject also makes its cache entries
expendable. A live run retains its identity through the report window. Request settlement and billed
cost survive cache eviction without allowing the deleted subject to be replayed or authorized.

Export requests and their S3 attempt ledger use aligned UUIDv7 request ranges. The operator creates
ranges on demand; the scheduled monthly job does not touch them. The splitter caps the entire DEFAULT
child before moving rows in one transaction, including the attempt ledger and active-request claims.
Retirement checks each request's terminal age and refuses any remaining download object or attempt
key. This keeps a delayed upload from losing its only cleanup record when a range is dropped.

## Related

- [Partition Pruning Hints](partition-pruning-hints.md)
- [Database Rules](../../../backend/data-stores/psql/AGENTS.md)
- PostgreSQL queue
- [RSS feed crawling](../../requirements/content/RSS-FEED-CRAWLING.md)
- [PostgreSQL schema-growth prompt](../../prompts/scheduled/postgresql-schema-growth.md) — recurring schema-growth classification audit against this policy.
