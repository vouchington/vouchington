# Job Replayability & Idempotency

glide-mq runs on Valkey, which is treated as ephemeral. If Valkey loses all data, every job must be
re-enqueueable and the system must converge back to its correct state from the Postgres source of
truth. Two requirements enforce this.

1. **Idempotency.** Every job handler is safe to run more than once. Handlers that write to Postgres
   use upserts, content-sha guards, or uniqueness constraints, and document the mechanism in the
   service function comment.
2. **Backfill.** Every replayable queue registers a backfill entry that scans Postgres and enqueues
   jobs for every entity missing a derived result. Backfills are triggerable from the admin queue
   page.

The [`hacker-news-flags` domain](../../../backend/queues/hacker-news-flags/README.md) on `background` recomputes post and RSS flags from current
PostgreSQL references. Scheduled repair covers lost URL refreshes. Readmission rescans due
lookup rows and enqueues refreshes on `hacker-news`. It skips URLs without a prior lookup.

The [psql Athena retention chain](../../../backend/queues/psql/README.md) recovers through the next enabled daily sweep. Each delete covers every expired date, so replay needs no separate backfill.

Scheduled entity reconciliation recovers lost exact-copy copyright checks for profile link
images and community profile and banner images. Placing an existing image leaves its timestamp
unchanged, so each page checks live, unwithheld placements on recently updated links and
communities. Replaying a match preserves its review.

WebSub subscription requests need no backfill: each row holds its next due time, and the sweep every
five minutes queues whatever is due. A conditional update claims the row before the request, so a
repeated job sends nothing. A lost delivery job is covered by polling.

WebSub pings for our own feeds are excluded from replay. A lost ping delays subscribers until the next
change to that feed or their own next poll.

## Rules for new jobs

- Side-effecting external sends (email, push, SMS, third-party webhooks) are excluded from replay,
  because replaying them would duplicate user-visible effects. Document the exclusion and reason.
- Every queue needs a non-dead-letter recovery path, because queues here keep no dead-letter queue
  and a terminally failed job is trimmed. Acceptable answers are a registered backfill, a
  self-healing dispatcher or reconciler whose next run recovers missed work, or an explicit
  accepted-loss record. "It used to land in the DLQ" is not a recovery path.
- A backfill only counts if its re-enqueue really succeeds. A stable custom `jobId` on a queue with
  numeric retention silently no-ops the re-enqueue once the prior job finished, because the id's
  uniqueness claim outlives the job. Let deduplication collapse in-flight duplicates instead. See
  the `job-queues` skill (references/job-design.md).
- The registry test validates structure, not completeness against the queue list; keeping the
  registry complete is a review responsibility.

Inbound ActivityPub acknowledges an accepted request after its signed envelope is admitted to
GlideMQ. PostgreSQL does not retain a second copy for recovery: Valkey loss can therefore lose an
accepted delivery. Exhausting a job's retries also drops its sensitive envelope after acceptance,
and remote senders are not expected to retry after `202`.

Outbound ActivityPub publishing recovers from PostgreSQL rows, not from jobs. The hourly
`activitypub-posts-recovery` and `activitypub-departures-recovery` jobs restart an unfinished fan-out
and an unfinished departure. A repeated delivery is safe: servers ignore an activity id or object they
already have. There is no historical backfill, because posts older than the opt-in are never sent.

See also the [backend queue reference](../../overview/architecture/queues/README.md).

The `find-your-friends` domain on `background` recovers lost syncs from eligible OAuth account
rows. The next daily dispatch or the provider's `find-your-friends-dispatch-<provider>` backfill
starts a fresh scan. An unfinished sync leaves the account eligible even if its continuation
was lost. Each page resolves the account again and skips an account that has been deleted.

Eval jobs use the [eval reconciliation sweep](../../../backend/workers/background/README.md)
instead of a historical backfill. It admits only due, unfinished requests. Replaying terminal
history would buy new provider calls and change the sample. A lost queue delivery cannot remove
an outstanding request from PostgreSQL. Synchronous pages enqueue their next delivery after
checkpointing. The claim revision distinguishes it from the active delivery, and a new claim
is still required before any provider call.

The `evals:retention` lane on `background` uses the [periodic sweep](../../../backend/workers/background/README.md#eval-run-retention) as its backfill. Each sweep finds both
sets over the current cap and runs whose cleanup was interrupted. PostgreSQL keeps the retirement
marker until the run has no children and can be deleted. Queue loss delays cleanup until the next sweep.

Community ban reconciliation uses a [singleton lane on `background`](../../../backend/workers/community-ban-reconciliation/README.md).
The PostgreSQL outbox survives a missed delivery and the scheduled sweep drains it. The worker
acknowledges each event in the same statement as its conditional membership removal. An event that
also owes agent prompt cleanup is acknowledged only after that job is admitted.

AI agent jobs set `removeOnFail` to `true`. For report-judgement reruns, appeal and dispute
resolution, and copyright recommendation runs, the worker records the failure in PostgreSQL on its
last attempt or when it throws `UnrecoverableError`. A crash or a stall past the limit skips that
write, so an active run is never inferred from the queue.

The report judgement operator backfill is a job chain. Operators can restart a lost chain through
the registered backfill, which checks for missing judgements in PostgreSQL.

Post proof expiry restarts from pending report deadlines every five minutes. A page passes an
ordered deadline and report ID to its continuation. Expiry rechecks the active request, receipt,
and legal hold before removing a post. Removal and report resolution commit together. A later
scheduled run recovers candidates after lost continuations or exhausted retries.
The [notifications worker README](../../../backend/workers/notifications/README.md) records which page and request states are replayed.

Save-triggered media delivery publishing (`notifications.processSyncMediaDeliveryRegistryImage`)
stages and enqueues apply jobs for only the changed image IDs (added and removed/replaced). It
is not deduplicated, because a save that lands while an earlier job for the same image runs would be
skipped. Each apply job is keyed by record ID and generation (`mode: 'simple'`), so a rapid save
followed by a removal publishes both transitions without waiting for the site-wide schedule. Every job re-proves delivery authority under placement locks and uses
monotonic record generations, so repeat execution is idempotent. If a sync job, continuation, or
Valkey state is lost, the five-minute scheduled `media-delivery-registry-reconciliation` sweep
recovers all unstaged and pending records from PostgreSQL.

| Backfill transition                       | Observable state                                      | Recovery                                     | Repeat behavior                                                            |
| ----------------------------------------- | ----------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------- |
| Admission fails                           | The current job fails before acknowledging its slice. | Its retry starts from the same job data.     | Pending judgement jobs deduplicate by target.                              |
| Admission succeeds and the reply is lost  | The next cursor is already queued or active.          | The parent retries.                          | A continuation with the same position deduplicates while active or queued. |
| Retries exhaust or Valkey loses the chain | The continuation stops advancing.                     | An operator starts a new traversal.          | Existing judgements are skipped, and pending jobs deduplicate.             |
| The traversal finishes                    | The last job returns `hasMore: false`.                | Queue retention trims the completed records. | A new trigger selects targets that still need a judgement.                 |

Automatic moderation-appeal and review-dispute resolution runs commit with their parent row, and the
queue job is admitted after the commit. If that admission fails, the error is only logged, and a
manual report-judgement rerun can lose its job to a crash the same way, so the run stays active and
no AI draft is produced until a scheduled sweep expires it. Expiring a run records its outcome and
releases the next admission; it does not recover the draft. Staff rerun the resolution manually,
which admits a new run and enqueues it again.
