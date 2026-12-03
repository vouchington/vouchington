# Queues

Orientation for background work. The queue list, job names, schedules, concurrency and payloads
are code: read `backend/queues/<domain>/`, the processors in `backend/workers/<domain>/` and the
worker policy in `backend/modules/worker-queue-inventory/`. This page records how the pieces fit
and why they are shaped this way. Authoring rules live in the
[queue authoring skill](../../../../.agents/skills/voucha-queue-authoring/SKILL.md).

Publisher-type relation changes register feed-publication work on the owning transaction.
After commit, a publisher-type capture dispatcher in the publication domain pages the immutable
changed-topic descriptor and resolves surviving feeds from primary state. Each mutation admits one snapshot root,
independently of its topic count; each dispatcher reads only the next bounded slice.
Retried pages reuse the change identity and cursor so effect admissions deduplicate. Capture successors keep their dispatcher lane, separate
from the effects they generate. Missing feeds do not stall topic progress; attachment and deletion writers own their corresponding publication
captures. This capture carries feed identities rather than a discoverability preimage.
Post-commit admission failure cannot undo the relation mutation. No reconciler reconstructs this
publisher-relation snapshot: loss before root admission or after terminal queue loss is accepted,
consistent with direct publication delivery; it must not be described as recovered by a sweep.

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

- `backend/queues/<domain>/` owns names, config, payload parsing and `enqueue*` helpers. It is safe
  for the API and workers to import and never imports a worker.
- `backend/workers/<domain>/` owns processors. A processor parses the payload and calls a
  [service](../services/README.md); business logic never lives in the worker.
- The PostgreSQL queue uses the same job names for scheduled crawl partition maintenance and
  operator actions. Only an authenticated admin request carries explicit classifier batch bounds;
  classifier ranges are never created or retired on a schedule. Scheduled partition cleanup carries
  `scheduledAiUsageRebuild: true` through its continuations. This allows it to rebuild around
  replay-protected AI usage rows. Manual cleanup leaves a replay-protected month attached.
  Explicit classifier ranges share one ordered lane. A bounded retention sweep publishes its next
  page as a distinct queued job so a backlog drains without waiting for the next schedule.
- `backend/worker-runtime/` wires workers, and `backend/entrypoints/{worker-cpu,worker-io}/` choose
  which run in a process. Infrastructure decides the deployed split; local development runs one
  process for everything.
- The shared `background` queue serves many small domains. A job is `<domain>.<name>`, a registry
  maps each to a handler, and ordering keys and concurrency are per domain or per job-family lane;
  pause remains per domain. ActivityPub reserves capacity for inbound and outbound delivery so
  hostile inbound traffic cannot occupy outbound delivery slots. Outbound follower-page dispatch
  has a separate lane so a large audience cannot queue behind its own delivery tasks. Outbound
  recovery has its own lane so a pending-state sweep can run while fan-out pages occupy dispatch
  slots. Domain rows retain the current ActivityPub publication state; indexed reconciliation can
  re-admit a missed distribution after a database commit or a failed continuation. Recovery carries
  each retained follower page's dispatch receipt into its replacement job, so a completed page
  resumes its continuation without re-admitting that page's delivery jobs. Inbound signed requests
  are carried by their queue jobs; successful admission returns `202`. Loss of an accepted Valkey
  job is accepted because remote senders do not retry after acceptance. A domain that needs both a
  domain-wide cap and per-entity ordering keeps its own queue.
- Marking a large inbox read starts with one bounded request write. Notification continuation jobs
  use a separate globally capped ordering lane to finish older unread rows under the request's
  upper ID, leaving later notifications unread. Automatic continuation is best effort: if its
  retries exhaust or Valkey loses the job, remaining unread PostgreSQL rows persist. This is an
  explicit accepted loss of queued progress; another mark-all request resumes bounded work from
  those rows. There is no durable request intent or automatic recovery for this user mutation.
- [Bluesky disconnect](../bluesky-disconnect.md) keeps its credential attached while bounded
  cleanup pages continue on the same domain lane. PostgreSQL's pending generation survives lost
  queue progress; phase-tagged cursors keep continuation identities distinct until final revocation.
- The shared `background-cpu` queue applies the same domain model to crawling, embedding, spend-cap
  coordination, and content analysis. URL and referral crawls use the same hostname ordering key,
  so they respect one external host limit. Provider limits use group rate windows; database-only
  work uses concurrency. Long network jobs keep their own lock settings. Operators can pause and
  inspect each domain without pausing unrelated CPU work.
  Domain processors load at dispatch so unrelated domains can start without initializing every
  processor dependency. Global upload maintenance retains startup initialization, and eager
  registry validation rejects unroutable jobs before the worker starts.
- An ordering lane's concurrency is a global cap across every worker process. The shared worker's
  `workerConcurrency` sizes slots in one process; adding processes does not multiply the lane cap.
  DynamicConfig sets lane caps at producer admission and scheduler registration. Dispatchers use
  separate lanes where GlideMQ's ordered group FIFO would otherwise place them ahead of ready tasks
  regardless of queue priority.
  GlideMQ retains each scheduler's template options. After changing a lane cap, let DynamicConfig
  reach queue producers, then restart the schedule-owning worker processes so they re-register all
  affected shared-queue templates. Later scheduled ticks use those persisted templates; an old
  template could otherwise reset the lane to its previous cap when that tick inserts a job.
- Unfurl jobs run with the shared CPU worker selection and can use Lightpanda. Deployments that
  select the CPU worker need the browser capability and capacity for unfurl work as well as crawls.

## Why queues are shaped this way

Hacker News flag maintenance runs independently of external lookups so provider throttling and
visibility controls do not delay convergence of stored filter state. URL changes admit bounded
pages of affected posts and feed items; a scheduled keyset repair revisits older entities when
queue delivery or a transition admission is lost. Workers apply the configured global concurrency
when they start, so a limit change takes effect after they restart. Entity-listener reconciliation only covers a
recent change window and cannot recover an old entity whose referenced URL changed independently.

Hacker News lookups have a dedicated external-service rate limit, isolating a flood of new URLs
from other background work. Detail reads re-admit missing or stale results after a lost or terminal
job. A separate bounded refresh readmission lane revisits known lookup state within its automatic
refresh window, recovering dropped refresh chains from persisted timestamps. It does not backfill
URLs whose initial lookup was missed; those may remain without references until normal admission.

Moderation reconciliation and embedding batch polling carry a fixed sweep boundary through bounded
continuations, so unchanged active rows cannot monopolize every page. Moderation reconciliation
indexes unfinished work so completed history cannot dominate page reads. Invalid-crawl cleanup
retains its age cutoff while committed deletions advance the remaining-work predicate; its candidate
index excludes successful historical crawls from each page. A continuation keeps work eligible
without holding a worker through the entire backlog.

RSS dispatch carries its lane, cursor position, fixed cutoff (`asOf`), fixed upper feed ID,
remaining admission budget (`remainingBudget`), and remaining raw-row read cap
(`remainingRawBudget`) in Glide continuations. All 10 lanes walk forward-only timestamp keysets over
dedicated covering partial indexes on `rss_feed_fetch_states`: healthy due Lanes 1–5 and backfill
Lanes 7–10 seek `(crawl_tier, COALESCE(last_fetch_succeeded_at, '-infinity'), rss_feed_id)` with
cursor key `lastFetchSucceededAt,id`, and cross-tier failing retry Lane 6 seeks
`(last_fetch_failed_at, rss_feed_id)` with cursor key `lastFetchFailedAt,id`, stopping at the first
row past the dynamic-config tier SLA or retry cutoff. Each page bounds its index walk to a
per-page `rawBudget` capped by `remainingRawBudget` and applies hostname backoff and rate-limit
eligibility inside the walk. When blocked hosts fill an entire page's `rawBudget`, the page returns
the last scanned `(sort key, id)` as `nextCursor` so continuations advance past the blocked prefix
to reach healthy feeds behind it and subsequent lanes, while decrementing both `remainingBudget`
(by admissions) and `remainingRawBudget` (by visited state rows, including hostname-filtered rows)
so the sweep still terminates within its raw-read cap. Healthy due lanes run ahead of the failing
retry lane, and backfill
lanes wait until earlier lanes finish. Friend-account dispatch and embedding stale cleanup still
advance by raw source IDs. A full page may need one empty continuation to confirm the tail while
keeping the physical read bound exact.

Moderation-history retention uses the existing PostgreSQL maintenance queue and a serial ordering
lane. A scheduled or operator seed starts a bounded sweep; each completed job immediately admits
a distinct continuation for only its unfinished record families. Native job receipts preserve the
page result before child admission, so a retry of a receipted parent reuses the same child identity.
PostgreSQL cursor progress remains authoritative; a crash before the receipt can replay bounded,
idempotent cleanup. Daily and operator seeds recover lost queue state or terminal failures.

Operational tombstone retention uses one retained PostgreSQL job per family. A productive partial
sweep yields its job so a backlog drains beyond the daily seed; a locked page completes and waits
for the next seed. Hostname-block roots detach bounded descendant and penalty references before
deletion, while a cursor advances past an unfinished hostname cleanup operation without erasing its
ownership.

Image deletion fences the asset before retiring its post and public-surface placements in bounded
continuations. Retirement advances through every inspected binding, including already-retired uses,
so recovery can safely replay a lost page without spending another placement revision. The existing
post cursor remains independent from placement retirement, and post completion and storage cleanup
wait until both placement families are exhausted. Each later continuation commits a bounded page of post resets and deletion revisions with its cursor and pending listener
admissions. Admission retries drain that receipt before mutating another page, so a lost queue
acknowledgement cannot reset a post again. Image maintenance re-admits unfinished deletions;
root admission coalesces overlapping sweeps so backpressure cannot accumulate dispatchers.
Source storage and quarantined-image renders are removed only after the final page commits and
its listener work is admitted. Quarantine deletion still requires a confirmed permanent copy.

The data-retention schedule runs in deployed environments so staging exposes retention failures
before production. Its Hacker News sweep removes a bounded number of expired URL snapshots;
committed deletions advance the next scheduled pass through any remaining backlog. Staging assigns the job lower queue priority to keep interactive and recovery
work ahead of housekeeping. Each AI retention family owns one fixed continuation identity in the
PostgreSQL maintenance queue. Daily seeds recover finished records but coalesce with live work.
Each bounded pass yields that same native job while backlog remains, so a large cleanup drains
without waiting for another daily schedule or multiplying independent chains. Committed deletion
advances pure deletion sweeps; guarded media sweeps retain positions past protected rows.
Membership retention pages persist their position. A capped run enqueues a retention continuation
step naming the membership families with more eligible rows, and that step reruns only those
families, keeping the backlog draining between schedules.
Copyright operational retention uses the same serialized PostgreSQL maintenance lane. Its
continuations name only the unfinished copyright families, so their bounded pages drain without
rerunning unrelated daily cleanup. A failed child admission fails the parent job for retry; the
stable child identity lets that retry reuse an already admitted continuation.
Copyright action reconciliation runs each sweep stage as its own job with its own cursor, page cap,
retry and failure, because stages that share one budget or cursor map hide which stage starved or
failed. Every stage reads committed state through an indexed predicate, so none waits for another
within a pass. One ordering lane with low concurrency bounds their combined load, and a stage that
finds more work enqueues its own continuation. The `email_queue` stage is the exception to the
indexed predicate: it re-derives the staff email queue projection of every live intake, because a
rolling deploy or rollback leaves rows that the previous release did not maintain and no index finds
them. It walks the intake primary key hourly, a capped page window per job, and writes only rows
whose facts differ, so a converged queue costs reads and no writes. It is a permanent backstop,
not a one-off repair: its cost grows with the intake count, and a window on `received_at` is not a
safe narrowing because a rollback can leave stale rows on old intakes. Revisit it if the hourly
walk becomes a measurable share of database load.
Terminal ActivityPub identity cleanup can yield the same retained family job while work remains,
so a daily seed is not a daily throughput ceiling. A finished fixed family id is reactivated by a
later real cleanup pass; an active or delayed job keeps its claim. Each family has its own serial
ordering lane, and every pass commits bounded SQL work before yielding.
Deleted-conversation cleanup follows the same retained-job pattern when the daily pass finds more
work. Its continuation runs only that family, so child notification pages do not make the daily
schedule the throughput ceiling. The persisted conversation cursor and pending-push checks remain
the source of progress and safety across jobs.
When another transaction holds a child row, the retained job finishes its claim and the next
scheduled cleanup retries from the persisted cursor after the lock clears.

Hostname blocking records one durable cleanup operation before admitting background work. Its
continuations page child hostnames, URLs, relations, creator penalties, and recalculation jobs with
stable identities; a bounded recovery sweep re-admits stalled operations after the commit/enqueue
window. Staff clients receive the operation identity and read its durable progress and totals.
Unblocking remains fenced until cleanup completes, so a newly accepted relation cannot race an
older block operation and be deleted by it.
Scheduled and manual vote-counter reconciliation share an ordering lane with continuations so
adding worker processes does not multiply admitted reconciliation work.

Ballot, user-agent, and vote-integrity detail sweeps likewise enqueue a bounded continuation
carrying only unfinished families; completed families wait for the next daily run, which also
revisits rows that became eligible after a cursor passed them.

An accepted topic-alias unlink is durable PostgreSQL state: the alias is already detached, and
the queue only delivers bounded deletion pages. A lost page is resumed from the aliases that are
still marked, so the queue is not a second source of truth and there is no dead-letter.

Final user purge commits bounded ownership and child-row progress before admitting its continuation
in the retention ordering lane. Moderator scans carry their position in the continuation job;
the scheduled scan can rediscover unfinished durable rows after lost admission. This keeps account
deletion from cascading into communities or requiring a worker to hold the whole purge backlog.

- **PostgreSQL is the source of truth; the queue is a delivery hint.** Deduplication reduces
  duplicate enqueues but is never the correctness boundary, so every processor is idempotent against
  durable state. There is no dead-letter queue: each queue needs a backfill, a self-healing
  reconciler, or a documented accepted loss. See [job replayability](../../../requirements/platform/JOB-REPLAYABILITY.md). Worker sizing is covered in [worker performance](../../../development/worker-performance.md).
- **Notification visibility follows each accepted content change.** Publication and other producers
  give reconciliation a distinct change identity. Post and RSS item visibility pages share an
  ordering group per content item, read current eligibility for each page, and continue by
  notification keyset. A newer change starts at the first notification, including when an older
  continuation is in flight. The bulk group is separate from user-waiting notification work.
- **Never enqueue and wait.** A request or job does not block on another job's result. Clients poll
  durable state; a job that needs a result calls the service directly.
- **Post-commit effects wait for admission, not completion.** When a mutation promises a cache
  invalidation, notification, or follow-up action, its completion waits for queue admission and
  the required Valkey writes. It never waits for worker execution or delivery to an external
  provider. Admission failure is reported once without rejecting an already committed request;
  durable reconcilers remain responsible for recovery. Advisory enrichment and independently
  scheduled reconciliation hints may run detached when they are outside the response contract.
  A response must not claim an action is queued while its admission is still pending.
- **Blocklist membership rebuilds wait out replica lag.** URL and email blocklist rebuilds read the
  replica. The job that follows a committed sync is delayed by a lag safety margin so that commit
  is visible, and the rebuild stays off the writer. A later commit leaves an already queued rebuild
  on that delay; steady commits must not keep pushing it back. A rebuild that is already active
  schedules one follow-up. The visibility check and the membership read share one read-only replica
  transaction, so a reader that has not replayed the stored transaction cannot publish ready. The
  ready marker is published only when no commit landed after that snapshot; otherwise that follow-up
  rebuilds again. Invalidation removes the ready marker even when the generation bump fails.
- **User-waiting jobs get their own queue.** Latency-critical mail a person is waiting on (login,
  verification) is isolated from bulk digest work, so it never waits behind a digest backlog.
- **A `limiter` exists only for an external rate limit.** Database-only work is throttled with
  concurrency. Provider 429s and domain pauses defer the single job (`moveToDelayed`, which spends no
  attempt), never `RateLimitError` or `worker.rateLimit()`, because those idle the whole shared
  worker and one slow provider would stall unrelated domains.
  Provider retry-after state is shared by its ordering lane and checked before provider work, so
  newly queued priority jobs observe the same cooldown while unrelated CPU domains keep running.
  Embedding batch creation uses one ordering lane per entity type for fair admission, a shared
  provider cooldown for 429 responses, and a renewable Valkey lease for its cross-type creation
  cap. A quota-delayed type releases that lease before deferral, leaving other ready types eligible.
- **Fan-out is paged.** Dispatchers and backfills enqueue one bounded page and continue through a
  cursor, so no run reads unbounded rows and priority stays meaningful.
- **Community member cache invalidation is paged.** Visibility, roster-visibility, archive and
  deletion mutations admit a post-commit dispatcher instead of loading every member on the request
  path. Each job invalidates one fixed-bound membership page and admits its cursor continuation.
  The post-commit admission fixes the membership upper bound. Each bounded page reads the primary,
  so replica lag cannot create a skipped keyset gap. The entity-listener reconciliation
  window re-admits missed roots from the community's durable row generation, including deleted
  communities.
- **A paged import survives a lost dispatcher.** User RSS and admin topic imports share the
  `background` queue, each import with its own dispatcher chain, so a large import never starves a
  small one. A dispatcher can be lost, so a scheduled sweep re-dispatches unfinished imports whose
  progress stopped; every step is idempotent, so the sweep is safe to repeat. Because imports have
  no row cap, an import's status is counters plus a keyset-paged row list, never every row at once.
  RSS row processing uses a nonblocking session lock because recovery and crawler continuations can
  overlap before the terminal update. A contending delivery defers; it does not repeat creation or
  quota side effects. These locks use a separate bounded connection pool so nested vote locks cannot
  exhaust the sessions needed to finish an import. No transaction stays open across feed I/O.
  Daily creation admission uses the durable row identity, so retrying a failed write reuses its
  quota charge. HTML discovery retains an outcome for each page in the row’s resolution chain;
  replay starts from the submitted URL and reuses completed hops, including protocol fallback.
  A successful crawl whose outcome cannot be persisted stays pending for recovery.
- **Instance metadata is optional.** Fediverse instance creation persists the topic before its
  NodeInfo enrichment job. The create response does not wait for an external host. A lost or
  exhausted enrichment job leaves nullable metadata unclassified; the topic and its hostname
  remain usable. This is accepted loss for advisory metadata, unlike an RSS import row, whose
  pending state has a recovery dispatcher.
- **Dispatchers rank below tasks across independent lanes.** Recovery and dispatch jobs use the
  lowest tier. Within an existing shared domain lane, GlideMQ's group FIFO decides the order before
  queue priority; those domains retain their established ordering.
- **Topic rating recompute is live and capped by its own lane.** Ratings must be near-real-time, so
  each job re-reads the topic's full rating history instead of keeping counters or a materialized
  view. The `vote-aggregation:topic-ratings` lane (limits owned by the background
  ordering caps and DynamicConfig) bounds that cost across all workers apart from election work;
  operators lower it if recompute load grows.
- **Email cannot be exactly-once.** PostgreSQL and the mail provider do not share a transaction, so
  each processor picks one contract: retryable (may duplicate) or at-most-once (a delivery marker is
  committed before the send, and may lose the email). Jobs marked sensitive are removed on either
  successful completion or failure so a credential never outlives the job.
- **Reauthentication email loss is recoverable by the person requesting a new code.** Its sensitive job may duplicate delivery on a retry, but verification still consumes a purpose-scoped code once.
- **Spend admission is single-sourced.** Every call that can incur billed model spend goes through
  one spend-cap decision point, and capped jobs park until the daily rollover instead of failing.
  The coordinator that releases them is deliberately not behind the provider limiter.
- **Background OpenAI responses are owned by the job that created them.** AI worker calls save
  each provider response id in their GlideMQ job, and a retry checks it before it can pay for
  another call. Conversation titles generated inline from an API request admit a delayed recovery
  job instead. Usage recording is best effort and a retry may call the provider again; the daily
  spend cap reads whatever usage rows exist. A terminal failure or stall can discard the only
  saved response id, leaving a provider generation running and its usage unrecorded; this is
  accepted loss for best-effort recovery.
- **Embedding cache deletion leaves safe Bloom false positives.** Writes add membership; operator
  actions and detected failures own full rebuilds. Retention does not schedule a full rebuild.
- **Deletion and money paths recover from durable rows.** Account deletion, membership refunds and
  OAuth exchange keep their work in PostgreSQL with fenced leases, so terminal queue failure can
  never silently mark the work complete or issue a duplicate refund.
- **Refund reconciliation advances past live leases.** Each dispatch page walks due work by
  availability and operation ID. The inspected-row budget defaults to 2,000 and has a hard
  maximum of 5,000. The job keeps its position and the pass cutoff in its payload even when
  inspection fills the page without claiming a lease. The next scheduled pass picks up skipped
  work, newly due work, and leases that were committed before an enqueue failed.

Administrative topic consolidation uses [durable operation progress](../../../../backend/workers/topic-merge/README.md)
to release writer locks between pages while keeping participants reserved until settlement.

## Vote-weight recovery

Account age milestones, membership expirations, and family-source changes have separate indexed
lookback windows. They enqueue the same idempotent recalculation from current facts;
expiration also includes direct memberships, whose recalculated weight may stay unchanged.
Family changes read each timestamp independently, including rejected provider evidence of any kind.
A bounded continuation preserves the original window and each unfinished branch's keyset. Its
stable identity prevents a retried parent from multiplying the remaining page chain.
Rejected evidence resolves durable lineage owners even after newer observations or retired
projections replace the rejected entitlement; its recipient keyset handles shared family sources. The
lookback deliberately re-reads recent changes while event-keyed job ids identify repeated triggers.
Operators expand the relevant DynamicConfig lookback after an outage; the next sweep recovers that
window without a relational checkpoint. Continuations retain their fixed window in job data.

OAuth linking, family mutations, passkey mutations and role grants leave a durable dirty marker in their transaction. This
protects changes that commit beyond a dispatch window or coalesce with an active event job. A separate
indexed recovery pass selects unrecalculated live accounts without administrator overrides. Successful
recalculation removes them from that set, so this pass needs no persisted timestamp cursor.

Source writers enqueue after commit. Operator backfills use the configured signal lookbacks through
bounded pages. The age backfill also recalculates every
eligible live user, recovering current weights even when the original membership signal has ended.
Replaying an event can reactivate its retained completed or failed queue record; a waiting or
running record keeps its claim. Election replay has its own
bounded dispatcher and does not recalculate weights or change administrator overrides.

## Membership verification recovery

Verification writes admit work after commit. Pending domain rows remain recoverable when admission
or Valkey state is lost; queue retention does not authorize an outcome. Recovery fixes a sweep's
upper UUID bound and continues by verification ID in job data, so a failing early verification cannot
starve later rows. Repeated scheduled sweeps revisit earlier IDs to cover out-of-order commits.
Verification tasks and recovery pages use separate concurrency lanes so externally submitted
purchases cannot occupy the dispatcher lane. Each verification retains its job and deduplication
identity while pending purchases, provider throttles, and missing provider configuration delay that
job without rejecting the purchase or notification. Per-verification ordering
isolates these waits; a token-owned Valkey execution lease enforces the global provider-call cap
and is released before deferral, so a delayed purchase cannot block unrelated verifications.
Source recovery admits the same canonical verification jobs. Bound Google notification receipts
remain pending until an outcome exists and finalize on receipt replay. Unbound token-lineage
discovery shares the execution cap while it waits for a user binding.

## Related architecture

- [Crawling](../reference-crawling-components.md) explains how URL and referral crawling share CPU
  execution while embed enrichment keeps its destination-host-limited I/O path.
- [AI platform](../ai-platform.md) describes model and embedding work.
- [Fediverse federation](../fediverse-federation.md) describes federation work.

RSS alias category recovery checkpoints raw item and feed positions with fixed sweep bounds for
each alias generation, so a page with no mapping changes still makes progress. It acknowledges a
generation only after its item and feed effects finish. A deleted alias rechecks current text
ownership after locking its affected category page; a newer owner's generation can then restore
the final mapping. Complete RSS category snapshots keep pending source changes separate from their
last completed projection. This lets ingestion advance without waiting on a projection's result
row, while competing projections serialize their own completion writes. Failed application or
notification admission leaves the source change pending for replay.

Topic name and slug jobs keep their own frozen continuation cursor. Community
digest recovery admits a bounded set of closed windows after its
sent-through cursor. Each window retains recipient-page progress on its GlideMQ job, yields under
backpressure, and advances the cursor only after the last page. Native job identities suppress
concurrent duplicate admission; recipient notification keys and delivery receipts make recovery
safe after a terminal job is re-admitted.

Each window fixes its final user before dispatch and inspects moderator memberships in index
order. Empty eligibility pages retain their within-user position; emitting a user skips that
user's remaining memberships. Archived community history therefore cannot expand one activation
or prevent later eligible moderators from receiving their digest.

Moderation summary dispatch uses active moderator memberships as its workset, so unrelated user
growth does not increase a digest sweep's cost. Shared moderators can span continuation pages;
per-period pending and sent claims prevent repeated summary construction without discarding
within-user progress. Eligibility changes do not strand the membership cursor.

Moderator email digests assemble large moderation workloads incrementally so one recipient cannot
monopolize shared workers. Each collection stage (memberships, reviews, applications, report posts,
reports, evaders, members, activity posts, replies, card) is its own job with its own page size and
batch cap in DynamicConfig, and the cursor and results later stages need travel in job data. The
stages form one chain per recipient, because escalated counts accumulate across stages, and a
per-recipient ordering lane keeps one stage running at a time. Because collection can outlive a
membership or selected content, every stage and the send revalidate current access and the
references included in the email.

Apple notification recovery fixes its sweep end before dispatch and advances by every inspected
pending-evidence row, including evidence for another provider. Empty Apple pages therefore still
continue on the same retained job. Recovery cursors preserve timestamp precision across queue
serialization. A full queue delays that job without advancing its cursor; later scheduled sweeps replay
retained pending evidence to recover late commits or lost queue state.

### Upload maintenance continuation

Upload cleanup retains phase progress on the actual maintenance job so a bounded page can yield
without spending a failure attempt. Snapshot persistence precedes side effects and subsequent
progress follows them. Retries can repeat an admission or object deletion if a worker stops
between an effect and its checkpoint; each image row owns immutable, never-reused S3 keys at
`imageUploads/<id>` and `images/<id>`, so a replayed cleanup can only delete that row's own
objects, while conditional `upload_source_deleted_at` acknowledgement, extraction admission
deduplication and idempotent provider deletion remain the replay boundaries. A resumed snapshot
never recaptures a moving global range. The shared scheduler lease skips fresh ticks that overlap
an active pass. Separate retained sweeps can revisit a row between passes: locking selectors on
written rows, never-reused per-image S3 keys, conditional acknowledgement and idempotent storage
deletion keep those effects replayable, while extraction admission deduplicates in-flight work.
Recovery advances only after its bounded page is admitted.

### Account security notifications

Account security notifications use the existing event-triggered email queue. The producer captures
the old primary before a settings mutation and enqueues that direct address after session
revocation; workers never resolve the recipient from the changed profile. Payloads are sensitive
and removed at their terminal outcome. Notification delivery is advisory: terminal delivery failure
is accepted loss, since account state cannot reconstruct a prior delivery address. Post-commit
admission failures are reported without changing the committed settings result.

## ActivityPub inbox envelopes

The inbox places the bounded signed request envelope in a GlideMQ job and returns `202` only after
queue admission. A digest of the request provides stable deduplication. The worker verifies the
signer and applies the protocol activity; PostgreSQL retains activity replay identities and domain
state, not a second copy of queued request bodies. GlideMQ owns job locks, retries and sender
delays. Valkey loss can discard an accepted delivery, and remote senders are not expected to retry
after `202`.

After validating the bounded body, inbound admission atomically reserves shared queue capacity.
Each accepted job holds its own reservation through retries and sender delays; terminal outcomes
and explicit removal release it independently of earlier jobs. Saturation produces a retryable
response before acceptance. Expired reservations are revalidated against their exact native jobs
during the next admission: missing or terminal jobs free capacity, while live paused jobs retain
their slots. The sweep also removes retained terminal inbound envelopes, so missed terminal events
cannot retain sensitive bodies or consume capacity indefinitely. Sensitive envelopes are removed
after terminal failure as well as completion, so retry exhaustion can
discard a delivery that was already acknowledged.

## Stripe purchase collisions

Membership projection commits immutable collision work before queue admission. That work captures
the displaced source, its binding, and the winning entitlement facts that projection would erase.
A bounded recovery sweep re-admits pending identities after a crash or queue loss. Stripe reads
run before the short case-write transaction; cancellation and refunds use the existing financial
operation ledger after commit. Work is removed only after reconciliation succeeds. Queue locks
own execution; repeated reads and unique invoice cases make overlapping deliveries safe.
Ambiguous invoices become durable staff-review records while valid sibling cases commit and
reconcile independently. Discovery then completes; staff review does not poll Stripe. Transient
provider failures retain retryable work. Reviews preserve the retained source, binding, invoice
identity and observed ambiguity until explicit staff disposition; they do not authorize a refund.
Disposition deletes that review. When staff supply a positive amount, the same transaction records
the reversal case from the stored lineage price and currency, unless that lineage and invoice
already have a case. The case insert precedes the review delete, the same order as discovery.
That transaction also records a moderator action for the staff actor. The deleted review id and
the disposition code stay in the action metadata. A created reversal case is a foreign key on
that action, because the case row remains.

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

Collision discovery uses Stripe GETs and introduces no provider mutation key. Refunds remain owned
by their persisted financial operation and use its existing provider idempotency key; cancellation
uses the existing terminal-state convergence check. Distinct collisions may inspect the same
subscription, but unique lineage/invoice cases preserve the first immutable cap and all later
attempts reconcile that case. Current producers, workers, and canonical schema share one contract.

The first committed invoice case remains authoritative. Earliest-collision lookup covers facts
visible to its statement, but an earlier provider event can commit after a later event has
already frozen that invoice's cap. This rare commit-order inversion is accepted: replay must
not rewrite a financial snapshot or increase an already allocated refund. Staff can inspect
the retained evidence rather than treating provider timestamps as a global commit order.

## Legal cache removal

Copyright withholds await legal cache eviction within their durable action completion boundary,
so losing a cache-purge queue job cannot leave a completed action without its purge. Failures
retain the action's existing retry and explicit operator-replay path. Account deletion keeps its
own durable external-work receipts. See the
[caching strategy](../reference-caching-strategy-client-side-personalization.md#cache-invalidation)
for why legal removal uses broad eviction while ordinary freshness follows the Worker TTL.
