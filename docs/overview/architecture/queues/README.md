# Queues

Orientation for background work. The queue list, job names, schedules, concurrency and payloads
are code: read `backend/queues/<domain>/`, the processors in `backend/workers/<domain>/` and the
worker policy in `backend/modules/worker-queue-inventory/`. This page records how the pieces fit
and why they are shaped this way. Authoring rules live in the
[queue authoring skill](../../../../.agents/skills/voucha-queue-authoring/SKILL.md).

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
- Domain READMEs hold what happens at each point a job can fail:
  [ActivityPub](../../../../backend/workers/activitypub/README.md),
  [background and evals](../../../../backend/workers/background/README.md),
  [community ban reconciliation](../../../../backend/workers/community-ban-reconciliation/README.md),
  [find your friends](../../../../backend/workers/find-your-friends/README.md),
  [Hacker News flags](../../../../backend/queues/hacker-news-flags/README.md),
  [notifications](../../../../backend/workers/notifications/README.md),
  [Athena retention](../../../../backend/queues/psql/README.md) and
  [topic merge](../../../../backend/workers/topic-merge/README.md).
- When a permanent RSS redirect hides a source topic, feed publication looks up live slugs, so it can
  miss the deleted topic's slug and name. The entity listener evicts those cache keys instead.
- GlideMQ retains each scheduler's template options. After changing a lane cap, let DynamicConfig
  reach queue producers, then restart the schedule-owning worker processes so they re-register all
  affected shared-queue templates. Later scheduled ticks use those persisted templates; an old
  template could otherwise reset the lane to its previous cap when that tick inserts a job.

## Why queues are shaped this way

Every queue needs a backfill, a self-healing reconciler, or a documented accepted loss; see
[job replayability](../../../requirements/platform/JOB-REPLAYABILITY.md). Worker sizing is covered
in [worker performance](../../../development/worker-performance.md).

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
- **ActivityPub publishing.** A lost check of one changed post is accepted: servers keep the older text
  until its next change. A server that is down for longer than the delivery retries (about 18 hours)
  misses that one edit or deletion. Hourly jobs restart a fan-out that stopped halfway and every
  unfinished goodbye of a person who left, for 30 days.
- **Mark-all-read continuation.** If its retries exhaust or Valkey loses the job, remaining unread
  PostgreSQL rows persist; another mark-all request resumes bounded work from those rows. There is
  no durable request intent or automatic recovery for this user mutation.
- **Hacker News lookups.** Readmission does not backfill URLs whose initial lookup was missed; those
  may remain without references until normal admission.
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

- **Landing-page analytics are a cache, not a record.** A read that misses Valkey enqueues one
  `landing-page-analytics.compute` job per page and answers `pending`; the worker queries Athena
  and writes the result with a TTL. A lost or failed job leaves the page pending until the next
  read enqueues it again, so no row or sweep backs it. Only workers have Athena access, and the
  `athena_enabled` flag in `landing-page-analytics-config` starts off.
- **Eval traffic stays off the production classifier queue.** It runs in its own lanes on
  `background`, not on `ai_agents`.
- **Topic-alias unlink is durable PostgreSQL state.** The alias is already detached, and the queue
  only delivers bounded deletion pages. A lost page is resumed from the aliases that are still
  marked, so the queue is not a second source of truth.
- **Retention runs in every deployed environment** so staging exposes retention failures before
  production.
- **Long-window retention runs on a monthly schedule,** which keeps the daily runs focused on
  short-window families. A lost continuation is recovered by the next monthly run, which scans the
  rows that remain.
- **Hostname unblocking stays fenced until cleanup completes,** so a newly accepted relation cannot
  race an older block operation and be deleted by it.
- **Blocklist membership rebuilds rely on the replica delay.** URL and email blocklist rebuilds read
  the replica after `replica-read-jobs-work-config.delay_ms`, and nothing checks how far behind the
  replica is. If lag outlasts the delay, the filter misses the newest domains until the next
  rebuild. A later commit leaves an already queued rebuild on that delay; a rebuild that starts
  sooner than the delay after the last commit queues itself again instead of reading. The ready
  marker is published only when no commit landed during the rebuild.
- **Frequent jobs wait for the replica instead of reading the primary.** The URL-created,
  post-deleted and content-unchanged post-updated listeners, mentions, language detection, single
  embeddings, the autotagger and conversation notifications start after a configurable delay and retry while their row is missing. The primary keeps its capacity for
  payments, sign-in and moderation. If lag outlasts the delay, an edit can be processed with its old
  text; if it outlasts the retries, the job is dropped.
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
- **Google Play recovery serializes pages.** Hourly starts and continuations share
  one ordering key. The [membership worker](../../../../backend/workers/memberships/README.md)
  checks the cursor and frozen end so a delayed continuation cannot restart a finished sweep.
- **Microsoft Store source jobs renew keys before verification.** The
  [membership worker](../../../../backend/workers/memberships/README.md) compares both key
  digests because several ordered source jobs and a client can update the same credentials.
- **Deletion and money paths recover from durable rows.** Account deletion, membership refunds and
  OAuth exchange keep their work in PostgreSQL with fenced leases, so terminal queue failure can
  never silently mark the work complete or issue a duplicate refund.
- **Vote-weight recovery has no relational checkpoint.** Operators expand the relevant
  DynamicConfig lookback after an outage; the next sweep recovers that window.

## Stripe purchase collisions

| Failure mode                     | Detectable state                                                            | Recovery and idempotency                                                                                                                                                             | Evidence                                                                                     |
| -------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Dispatch failure                 | Pending collision without a live task                                       | Recovery re-admits the stable work id                                                                                                                                                | `case-producer.test.mts`: lost admission recovery                                            |
| Provider non-consumption         | Work retained; invoice read fails                                           | Queue retry or next recovery repeats read                                                                                                                                            | `provider-observation-projection.hardening.test.mts`: Stripe outage                          |
| Provider consumption, DB failure | Work retained; financial operation has a stable request identity            | Existing cancellation/refund reconciliation reuses the operation                                                                                                                     | [Financial operation contract](../../../checklists/reference-financial-stripe-variant.md)    |
| Duplicate-Checkout member notice | Work retained if the notice insert fails; a failed push enqueue is reported | A retry inserts it once per `event_key`; [push recovery](../../../../backend/services/notifications-push/push-intent-recovery.mts) re-enqueues its durable intent every five minutes | `duplicate-notice.test.mts`: push cannot be queued; `push-intents.test.mts`: pending intents |
| Durable commit, reply loss       | Invoice case already exists and work remains                                | Unique lineage/invoice insertion is a no-op; existing operation reconciles                                                                                                           | `case-creation.test.mts`: immutable case replay                                              |
| Retry/reconciliation             | Pending work with existing case or operation                                | Cases and provider operations retain their logical identities                                                                                                                        | `case-producer.test.mts`: processing and recovery                                            |
| TTL expiry                       | No collision-work TTL                                                       | Financial intent survives queue retention                                                                                                                                            | Work row persists until successful reconciliation                                            |
| Orphan cleanup                   | Task id no longer resolves to pending work                                  | Processor exits without provider I/O                                                                                                                                                 | `provider-observation-projection.hardening.test.mts`: completed work replay                  |
| Normal terminal removal          | Reconciliation succeeds                                                     | Delete pending work; terminal task removes its queue identity                                                                                                                        | `case-producer.test.mts`: completed work not redispatched                                    |

The first committed invoice case remains authoritative. Earliest-collision lookup covers facts
visible to its statement, but an earlier provider event can commit after a later event has
already frozen that invoice's cap. This rare commit-order inversion is accepted: replay must
not rewrite a financial snapshot or increase an already allocated refund. Staff can inspect
the retained evidence rather than treating provider timestamps as a global commit order.

## DSA statement replay

After an administrator rearms a submission, the API queues its ID when the submission switch and start date are set. Only the notifications worker needs the provider credentials. The pending row remains recoverable by the scheduled sweep.

## Copyright case purge

A failed storage delete leaves its claim for the normal retry policy, and the monthly admission
rediscovers claims after exhausted retries. Pausing deletion leaves pending claims intact.

## Legal cache removal

A copyright action completes with its cache purge recorded as owed, in
`copyright_notice_cache_purge_work_items`. The first attempt follows the commit, and the `purges`
stage of the copyright action reconciler retries it until it succeeds, without an attempt limit
([transition matrix](../../../../backend/workers/notifications/README.md#copyright-cache-purge)).
Account deletion keeps its
own durable external-work receipts. See the
[caching strategy](../reference-caching-strategy-client-side-personalization.md#cache-invalidation)
for why legal removal uses broad eviction while ordinary freshness follows the Worker TTL.

## AI agent pacing

The `ai_agents` queue shares `jobs_per_minute` and `tokens_per_minute` across providers. A GlideMQ
worker limit covers the whole queue, and each classifier run can call whichever provider its prompt
revision names. Raising either limit speeds up every provider's jobs. The limits, their ceilings
and the quota they are derived from are in the
[queue config](../../../../backend/queues/ai-agents/config.mts).

## Vote aggregation recovery

A vote recount reads the replica, and no later recount follows the last vote of a burst. The delay in
its enqueue options is the only guard against lag, with no comparison against the primary: if the
replica is further behind than `replica-read-jobs-work-config.delay_ms`, the total stays wrong until
the next vote on that item. Raise the delay if lag gets close to it.

GlideMQ can leave a group idle with a parked job after a long run of debounce skips
([#9143](https://github.com/vouchington/vouchington/issues/9143)), and its stalled-job recovery only
sees claimed jobs. The worker therefore checks the vote-aggregation group on a timer and hands a stuck
one to GlideMQ's own scheduler. Recheck this workaround when upgrading GlideMQ.

## Related architecture

- [Crawling](../reference-crawling-components.md) explains how URL and referral crawling share CPU
  execution while embed enrichment keeps its destination-host-limited I/O path.
- [AI platform](../ai-platform.md) describes model and embedding work.
- [Fediverse federation](../fediverse-federation.md) describes federation work.
