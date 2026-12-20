# Queues

Orientation for background work. The queue list, job names, schedules, concurrency and payloads
are code: read `backend/queues/<domain>/`, the processors in `backend/workers/<domain>/` and the
worker policy in `backend/modules/worker-queue-inventory/`. This page records how the pieces fit
and why they are shaped this way. Authoring rules live in the
[queue authoring skill](../../../../.agents/skills/voucha-queue-authoring/SKILL.md).

Two independent background jobs use separate ordering keys. Each handles at most
`evals.expiry_batch_size` cases per delivery (default 100, maximum 1000).

- Hourly, `evals-repair-sources` checks one descending page of unmarked source references.
  It copies deletion times from posts and RSS items. The same SQL statement
  saves the last scanned ID in `eval_case_repair_cursors`. A short or empty page clears the
  boundary so the next run starts at the newest case.
- Daily, `evals-expire-cases` removes the oldest cases whose sources were deleted at least
  90 days ago. It runs even when a repair pass is incomplete. Neither job enqueues another page.

The PostgreSQL queue serializes [first splits](../partitioning-strategy.md) with explicit
operator ranges. A timer only enqueues the due stage, so a future deadline never occupies
the operator lane. Daily partition cleanup also checks each family for expired checks.

## Topology

```mermaid
flowchart LR
  API[API and services] -->|enqueue helpers| Q[(GlideMQ on Valkey)]
  Sched[schedulers and dispatchers] --> Q
  Q --> CPU[worker-cpu]
  Q --> IO[worker-io]
  CPU --> S[services]
  IO --> S
  S --> PG[(PostgreSQL source of truth)]
  S --> V[(Valkey derived state)]
```

- The shared `background` queue serves many small domains. A job is `<domain>.<name>`, a registry
  maps each to a handler, and ordering keys and concurrency are per domain or per job-family lane;
  pause remains per domain.
- When a permanent RSS redirect hides a source topic, the entity listener evicts its cache keys
  after commit. Feed publication looks up live slugs, so it can miss the deleted topic’s slug
  and name. Both paths request the same debounced top-hashtag refresh.
- Daily retention seeds operational tombstones, AI retention and terminal ActivityPub families.
  Each family lane owns its first page and every continuation. Each follower distribution
  invocation shares one child page across deliveries and selected recipients, then revisits the
  oldest remaining terminal distributions without rerunning unrelated daily work.
- GlideMQ retains each scheduler's template options. After changing a lane cap, let DynamicConfig
  reach queue producers, then restart the schedule-owning worker processes so they re-register all
  affected shared-queue templates. Later scheduled ticks use those persisted templates; an old
  template could otherwise reset the lane to its previous cap when that tick inserts a job.

## Why queues are shaped this way

Every queue needs a backfill, a self-healing reconciler, or a documented accepted loss; see
[job replayability](../../../requirements/platform/JOB-REPLAYABILITY.md). Worker sizing is covered
in [worker performance](../../../development/worker-performance.md).

### Experiences rename cutover

Drain moderation-summary jobs with the old release and schema before applying the rename.

1. Disable the `email-digests-moderation-summary` scheduler and its manual trigger. Use an
   old-release build that removes that manifest entry from every schedule-owning process and
   from the scheduled-job operator registry. Verify the scheduler is gone from `background`
   and prevent old schedule owners from re-registering it.
2. Leave old workers consuming `email-digests`. Let admitted dispatchers enqueue their remaining
   pages and let collection stages finish and send. Check the shared `background` queue for
   `email-digests.dispatchCommunityModerationSummaryEmails`, every
   `email-digests.collectModerationSummary*` job, and
   `email-digests.processSendCommunityModerationSummaryEmail`. Scan all pages of waiting,
   active, and delayed jobs, including retry backoff. Proceed only when every matching count is
   zero and operators have fenced manual retries of terminal old jobs.
3. While the old release is still running, open the admin Dynamic Config UI
   (`/admin/dynamic-config`) and record any `row_cap` and `window_years` overrides under
   `topic-data-point-insights-config`. The new release no longer registers this namespace.
4. Stop the old database consumers, apply the schema migration, then start the matching new
   consumers. Restore the scheduler and manual trigger with the new release. Keep old terminal
   payloads out of replay after the cutover.
5. After deployment, reapply the recorded overrides under `topic-experience-insights-config`
   in the admin Dynamic Config UI.

### Accepted losses

- **Publisher-relation feed publication.** Post-commit admission failure cannot undo the relation
  mutation. No reconciler reconstructs this publisher-relation snapshot: loss before root admission
  or after terminal queue loss is accepted, consistent with direct publication delivery; it must
  not be described as recovered by a sweep.
- **ActivityPub inbox.** The inbox returns `202` only after queue admission, and PostgreSQL keeps
  replay identities and domain state, not a second copy of queued request bodies. Loss of an
  accepted Valkey job is accepted because remote senders do not retry after acceptance. Sensitive
  envelopes are removed after terminal failure as well as completion, so retry exhaustion can
  discard a delivery that was already acknowledged.
- **Mark-all-read continuation.** If its retries exhaust or Valkey loses the job, remaining unread
  PostgreSQL rows persist; another mark-all request resumes bounded work from those rows. There is
  no durable request intent or automatic recovery for this user mutation.
- **Hacker News lookups.** The refresh readmission lane does not backfill URLs whose initial lookup
  was missed; those may remain without references until normal admission.
- **Instance metadata is optional.** A lost or exhausted NodeInfo enrichment job leaves nullable
  metadata unclassified; the topic and its hostname remain usable. An RSS import row is different:
  its pending state has a recovery dispatcher.
- **Background OpenAI responses.** A terminal failure or stall can discard the only saved response
  id, leaving a provider generation running and its usage unrecorded.
- **Account security notifications.** The producer captures the old primary address before the
  settings mutation; workers never resolve the recipient from the changed profile. Terminal
  delivery failure is accepted, since account state cannot reconstruct a prior delivery address.
- **Reauthentication email.** Loss is recoverable by the person requesting a new code. Its
  sensitive job may duplicate delivery on a retry, but verification still consumes a
  purpose-scoped code once.

### Decisions

- **Community ban reconciliation has a dedicated I/O queue.** Bans and admissions write
  reconciliation events in the same transaction as the domain change. The [worker](../../../../backend/workers/community-ban-reconciliation/README.md)
  consumes one event per job delivery, and a recurring sweep recovers missed deliveries.
- **Landing-page analytics are a cache, not a record.** A read that misses Valkey enqueues one
  `landing-page-analytics.compute` job per page and answers `pending`; the worker queries Athena
  and writes the result with a TTL. A lost or failed job leaves the page pending until the next
  read enqueues it again, so no row or sweep backs it. Only workers have Athena access, and the
  `athena_enabled` flag in `landing-page-analytics-config` starts off.
- **Eval traffic stays off the production classifier queue.** The shared I/O worker runs
  `evals.run` and `evals.reconcile` in separate lanes. Synchronous Decisions pages requeue
  on the same task lane as soon as their checkpoint commits.
  The [eval worker](../../../../backend/workers/background/README.md) recovers outstanding
  requests from PostgreSQL and polls provider batches without occupying a slot between polls. The
  [eval retention queue](../../../../backend/workers/eval-retention/README.md) runs one scheduled
  sweep at a time and converges even on idle sets.

- **Topic-alias unlink is durable PostgreSQL state.** The alias is already detached, and the queue
  only delivers bounded deletion pages. A lost page is resumed from the aliases that are still
  marked, so the queue is not a second source of truth.
- **Retention runs in every deployed environment** so staging exposes retention failures before
  production.
- **Long-window retention runs on a monthly schedule.** Multi-year payment ledgers, Stripe events,
  and 12-to-84-month history sweeps run on `data-retention-cleanup-monthly` with bounded in-run
  lock-contention retries and `data-retention-monthly__*` continuations, keeping daily
  `data-retention-cleanup-daily` runs focused on short-window families.
- **Case-free copyright history uses two monthly data-retention jobs.** Repeat-infringer reviews
  and delivery replay history continue by keyset. Each family retries separately, and the next
  monthly run can recover a lost continuation by scanning the rows that remain.
- **Hostname unblocking stays fenced until cleanup completes,** so a newly accepted relation cannot
  race an older block operation and be deleted by it.
- **Blocklist membership rebuilds wait out replica lag.** URL and email blocklist rebuilds read the
  replica, so the job that follows a committed sync is delayed by a lag safety margin. A later
  commit leaves an already queued rebuild on that delay; steady commits must not keep pushing it
  back. The ready marker is published only when no commit landed after the rebuild's snapshot.
- **RSS import row locks use a separate bounded connection pool** so nested vote locks cannot
  exhaust the sessions needed to finish an import. The lock is nonblocking because recovery and
  crawler continuations can overlap; no transaction stays open across feed I/O.
- **Topic rating recompute is live and capped by its own lane.** Ratings must be near-real-time, so
  each job re-reads the topic's full rating history instead of keeping counters or a materialized
  view. Operators lower the lane cap if recompute load grows.
- **Email cannot be exactly-once.** PostgreSQL and the mail provider do not share a transaction, so
  each processor picks one contract: retryable (may duplicate) or at-most-once (a delivery marker is
  committed before the send, and may lose the email).
- **Spend admission is single-sourced.** Every call that can incur billed model spend goes through
  one spend-cap decision point, and capped jobs park until the daily rollover instead of failing.
  The coordinator that releases them is deliberately not behind the provider limiter.
- **Embedding cache deletion leaves safe Bloom false positives.** Writes add membership; operator
  actions and detected failures own full rebuilds. Retention does not schedule a full rebuild.
- **Deletion and money paths recover from durable rows.** Account deletion, membership refunds and
  OAuth exchange keep their work in PostgreSQL with fenced leases, so terminal queue failure can
  never silently mark the work complete or issue a duplicate refund.
- **Vote-weight recovery has no relational checkpoint.** Operators expand the relevant
  DynamicConfig lookback after an outage; the next sweep recovers that window.

Administrative topic consolidation uses [durable operation progress](../../../../backend/workers/topic-merge/README.md)
to release writer locks between pages while keeping participants reserved until settlement.

## Stripe purchase collisions

| Failure mode                     | Detectable state                                                 | Recovery and idempotency                                                   | Evidence                                                                                  |
| -------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Dispatch failure                 | Pending collision without a live task                            | Recovery re-admits the stable work id                                      | `case-producer.test.mts`: lost admission recovery                                         |
| Provider non-consumption         | Work retained; invoice read fails                                | Queue retry or next recovery repeats read                                  | `provider-observation-projection.hardening.test.mts`: Stripe outage                       |
| Provider consumption, DB failure | Work retained; financial operation has a stable request identity | Existing cancellation/refund reconciliation reuses the operation           | [Financial operation contract](../../../checklists/reference-financial-stripe-variant.md) |
| Durable commit, reply loss       | Invoice case already exists and work remains                     | Unique lineage/invoice insertion is a no-op; existing operation reconciles | `case-creation.test.mts`: immutable case replay                                           |
| Retry/reconciliation             | Pending work with existing case or operation                     | Cases and provider operations retain their logical identities              | `case-producer.test.mts`: processing and recovery                                         |
| TTL expiry                       | No collision-work TTL                                            | Financial intent survives queue retention                                  | Work row persists until successful reconciliation                                         |
| Orphan cleanup                   | Task id no longer resolves to pending work                       | Processor exits without provider I/O                                       | `provider-observation-projection.hardening.test.mts`: completed work replay               |
| Normal terminal removal          | Reconciliation succeeds                                          | Delete pending work; terminal task removes its queue identity              | `case-producer.test.mts`: completed work not redispatched                                 |

The first committed invoice case remains authoritative. Earliest-collision lookup covers facts
visible to its statement, but an earlier provider event can commit after a later event has
already frozen that invoice's cap. This rare commit-order inversion is accepted: replay must
not rewrite a financial snapshot or increase an already allocated refund. Staff can inspect
the retained evidence rather than treating provider timestamps as a global commit order.

## Copyright case purge

The PSQL worker commits relational erasure and storage claims together. Each activation processes
one version page for one object. The active job yields with its original case ID until no claims
remain. A failed delete leaves the claim for the normal retry policy. Monthly admission rediscovers
claims after exhausted retries. Pausing deletion leaves pending claims intact.

## Legal cache removal

Copyright withholds await legal cache eviction before marking the action complete. Failures
retain the action's existing retry and explicit operator-replay path. Account deletion keeps its
own durable external-work receipts. See the
[caching strategy](../reference-caching-strategy-client-side-personalization.md#cache-invalidation)
for why legal removal uses broad eviction while ordinary freshness follows the Worker TTL.

## Related architecture

- [Crawling](../reference-crawling-components.md) explains how URL and referral crawling share CPU
  execution while embed enrichment keeps its destination-host-limited I/O path.
- [AI platform](../ai-platform.md) describes model and embedding work.
- [Fediverse federation](../fediverse-federation.md) describes federation work.
- [Bluesky disconnect](../bluesky-disconnect.md) describes credential cleanup that survives lost
  queue progress.
