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
  admin status preview caps row probes and marks unchecked children `check-pending`. Guarded
  retirement checks protections in the same transaction as ordinary detach.
- The anonymous `reporting_source_day_events` ledger has age-based retention, no DEFAULT, and
  no foreign keys. Its monthly retirement checks the range and uses standalone
  `DETACH PARTITION CONCURRENTLY`, so writes to other months can proceed. A pending detach hides
  the old month from new parent reads. The next sweep uses `FINALIZE` if detach was interrupted.
  A retirement marker on the child lets the sweep find and drop it if detach committed but drop
  did not. Tables with preservation or erasure requirements, and tables whose outgoing foreign
  keys can block other writers during teardown, retain transactional retirement.

- A hold keeps a past-retention child whole except for the tables whose INSERT triggers leave a
  historical row unchanged (`REBUILDABLE_HELD_TABLES` in `held-row-sources.mts`: the review
  dispute history and the MCP call audit). For those, the same locked transaction rebuilds the
  child instead: the rows an active hold protects (and, for disputes, rows of a dispute still
  inside its complaint window) go to a transaction-local temporary table, the child retires
  through the ordinary path, and a new child with the same name and bounds receives them. Rows no
  hold protects therefore leave on the retirement schedule. The hold predicates are the same
  definitions the refusal uses (`held-row-sources.mts`). A child with more protected rows than
  the `max_held_rows` cap in `partition-cleanup-config.mts` stays whole, so the ACCESS EXCLUSIVE
  window stays short, and the `held_rebuild_enabled` switch in the same config turns the rebuild
  off at runtime. Once no hold remains the ordinary drop retires the child. Post clearance and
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

### Reporting ledger retirement after worker rollback

A worker release from before concurrent retirement discovers only rows in `pg_inherits`. After
rolling back to that release, check for marked reporting children before relying on its scheduled
sweep. Run the inventory on the writer.

```sql
SELECT child.relname, inheritance.inhdetachpending
FROM pg_class AS child
LEFT JOIN pg_inherits AS inheritance
  ON inheritance.inhrelid = child.oid
  AND inheritance.inhparent = 'reporting_source_day_events'::regclass
WHERE child.relnamespace = current_schema()::regnamespace
  AND starts_with(child.relname::text, 'reporting_source_day_events__p_')
  AND obj_description(child.oid, 'pg_class') = 'voucha: monthly partition retirement in progress'
ORDER BY child.relname;
```

Verify the marked child's month is past the
[reporting ledger's declared retention window](../../../backend/data-stores/psql/config-driven/utils/partition-config-monthly.mts),
measured from its exclusive upper bound. An attached child with `inhdetachpending = false` can be left to the rolled
back worker. For a pending child, run `ALTER TABLE reporting_source_day_events DETACH PARTITION
<child> FINALIZE`. Once the marked child is detached, verify it has no parent in `pg_inherits`, then
run `DROP TABLE <child>` without `CASCADE`. Repeat the inventory to confirm the repair.

### Foreign keys into partition parents

Detaching a child requires clearing references into that child. PostgreSQL applies the foreign
key's `ON DELETE` action when deleting rows. A partition drop does not run those actions.

- Posts, RSS items, and the post category and related-entity tables use partitions to scope work
  to the owning entity. Their keys preserve dependent content, moderation records, and relation
  state for the specific entity. Expiry and deletion work on rows. A partition-drop request
  without a declared retention window is refused.
- Agent moderation, post topic recommendations, and notifications keep references tied to the
  exact result, recommendation, or delivery being tracked. Sessions and push subscriptions keep
  login grants and delivery receipts tied to their owning credentials. These parents have no
  whole-partition expiry. Removing rows invokes their foreign-key actions.
- Retained post, RSS-item, and image identities and retained image placement bindings can outlive
  the live content. Their keys preserve evidence, deduplication, and delivery bindings while any
  owner still needs them. Cleanup reclaims unreferenced rows, so the age of a partition alone
  cannot determine when those rows may disappear.
- Crawl history has a whole-partition expiry. The pre-detach cleanup clears nullable crawl
  pointers on Gemini batches, referral links, and RSS import discoveries. It deletes Gemini
  batch entities that reference retiring chunks.
- An active export claim references the request it gates. The terminal request update deletes
  its claim, and export range retirement refuses any unfinished request.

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
physical children as aligned explicit ranges in one transaction. A new DEFAULT receives later
results. The worker samples the DEFAULTs before opening the DDL transaction and checks the
detached rows again before attaching them. Expired DEFAULT results
and candidate snapshots are pruned in bounded pages, so a missed sealing window cannot permanently
block later range creation. Candidate snapshots join the aligned range because their batch-scoped
configuration is part of the retained decision payload. Calls and batches remain ordinary tables;
their bounded cleanup follows the result and snapshot pages. Classifier
range retirement is operator initiated. A bounded read-only preflight checks for pending work before
opening the DDL transaction. The worker repeats the check after detach and before dropping the children. An unfinished superseded run can become current again, so it also defers
retirement. The indexed pending-run probe works independently of the range's creation row budget.

Export range creation seals the attempts range before deleting requests from the DEFAULT. A racing
attempt that lands after staging makes PostgreSQL reject the attach and roll back the operation.
The operator can retry with the attempt included. The worker checks the total rows in each DEFAULT
against the row budget before DDL and caps the rows moved from each table. Concurrent writes outside
the range can grow either DEFAULT after the sample. The statement timeout bounds attach validation.
Request and attempt moves preserve the rows actually deleted, including updates committed during
the move. Export claims, upload leases, and completion writes retry PostgreSQL deadlocks before
the worker handles the error. Request lookups that find no row take a fresh snapshot so they can
see a request moved by an overlapping split. Account erasure returns to account-data cleanup if
finalization finds a retained export attempt or an export that still needs cleanup.

Partition operations rely on the relation locks PostgreSQL takes for the DDL and foreign keys.
A lock timeout aborts the transaction so an operator can retry or monthly maintenance can pick up
the missing partition on its next pass.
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
ranges on demand. The splitter samples each DEFAULT against the preflight budget and caps how many
rows it moves per table. The statement timeout bounds attach validation if writes grow the DEFAULT
after sampling. The transaction stages moved attempts in a temporary table and restores active-request claims.
Retirement checks terminal age and remaining download or attempt keys in a bounded read-only preflight,
then repeats the checks on the detached children. This keeps a delayed upload from losing its only cleanup record when a range is dropped.

## Related

- [Partition Pruning Hints](partition-pruning-hints.md)
- [Database Rules](../../../backend/data-stores/psql/AGENTS.md)
- PostgreSQL queue
- [RSS feed crawling](../../requirements/content/RSS-FEED-CRAWLING.md)
- [PostgreSQL schema-growth prompt](../../prompts/scheduled/postgresql-schema-growth.md) — recurring schema-growth classification audit against this policy.
