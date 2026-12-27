---
name: voucha-queue-authoring
description: Vouchington GlideMQ queue conventions - packages, payloads, enqueues, workers, retries, schedules. Use when adding or changing anything under backend/queues, backend/workers, or an enqueue call.
---

# Vouchington Queue Authoring

Load `job-queues` and `queue-rules` first; they own the generic rules (priority kinds, shared
queues, ordering lanes, payload safety, replay, job IDs, backlog guards, schedulers, flows,
backfills, transition matrix). This skill holds Vouchington's package, registry, and policy facts.

Before launch, override `queue-rules` for job renames and payload changes. Ship producers,
consumers and schema together in one step with no support for the old shape.

## Placement

- Update the domain queue/worker README, the
  [queue architecture notes](../../../docs/overview/architecture/queues/README.md), and, when
  applicable, the replayability matrix, scheduled/backfill registries, and placement policy.
- A queue of its own is listed in the
  [placement policy](../../../backend/modules/worker-queue-inventory/worker-queue-policy.json) and
  states why it exists in
  [`worker-queue-reasons.json`](../../../backend/modules/worker-queue-inventory/worker-queue-reasons.json);
  a test fails without the reason.
- Workers use the shared Valkey command client. Set `dedicatedCommandClient: true`, which opens one
  more connection per process, only for a worker busy enough to delay other workers' heartbeats, and
  state that reason beside the option. Existing uses without a reason are not a precedent.

## Priorities, lanes, and the shared queue

- Task jobs use the queue's default priority; dispatchers, cleanup, recovery, and backfills use
  the dispatcher tier so they run behind the tasks they create.
- The shared queue is `background`: register a domain in its
  [registry](../../../backend/queues/background/config.mts). Pause, retry, and stats are per
  domain, and pausing is a domain-control database field, not `Queue.pause()`.
- Classify external 429 and `Retry-After` through `@modules/queue-errors`.
- Ordering-key caps are read from DynamicConfig.

## Jobs that read the replica

A job can start before the replica has the write that enqueued it. Unless it serves payments, sign-in or moderation, keep its reads on the replica and make it wait:

- Spread `replicaReadJobOptions()` (`@data-stores/valkey-glide-mq/replica-read-jobs`) into the enqueue options. It sets the delay and retries from the `replica-read-jobs-work-config` setting; never hard-code a delay for replica lag.
- When the row is missing, throw `ReplicaRowMissingError` (`@modules/queue-errors/replica-row-missing`) instead of returning. The `background` and `background-cpu` processors retry it and end the last attempt quietly, because the row may have been deleted. On another queue, wrap the processor in `settleMissingReplicaRow`.
- When a missed write would leave a stored value wrong, compare the replica with one cheap primary lookup and throw `ReplicaBehindError` (same module) if it is behind. It is retried the same way, but the last attempt is reported. Vote recounts do this in `aggregateElectionVoteStatsFromReplica`.
- Code that calls such a processor directly, such as a sweep over many rows, catches `ReplicaRowMissingError` for each row and goes on, so one deleted row cannot stop the rest.
- Before delaying a job, check that nothing else needs its result right away. Move such a write into the transaction that enqueues the job, as saving a URL does with its hostname's crawler.
- A row that exists but is older than the write is not detected without that comparison. When acting on old data does lasting harm and no cheap comparison exists, read the primary and say why in a comment.

## Fan-out and schedules

- Use the [paged-dispatcher helper](../../../backend/data-stores/valkey-glide-mq/paged-dispatcher.mts)
  with DynamicConfig page, queue-depth, and backoff limits; dispatchers retry indefinitely and
  keep state in job data, not PostgreSQL. Cursor keys are unique and never move backward; a
  forward-only timestamp qualifies only when advancing it takes the row out of the reader's filter
  (the RSS dispatcher's healthy lanes `lastFetchSucceededAt,id` and failing retry lane `lastFetchFailedAt,id` are the one user). The depth threshold is a soft admission limit that
  includes dispatcher jobs; a threshold below an unread control backlog blocks admission until an
  operator raises it. Record ownership of row-admission fences before bulk enqueue and clean them
  in bounded batches after the page receipt is durable. To re-admit a retained terminal row, WATCH
  its job hash on a dedicated connection and remove it with GlideMQ's native function in the same
  transaction.
- Define every scheduled job through `@modules/scheduled-job-manifest` (scheduler ID, repeat rule,
  template, environment gate, typed operator surface). Build template options with
  `toSchedulerTemplateOptions`. Keep `schedules.mts` with an empty `jobs` array and its
  `SCHEDULE_DEFINITIONS` entry when the last job is removed. Never call `removeJobScheduler`
  outside the manifest helper.
- Register every replayable queue in `BACKFILL_REGISTRY` and record exclusions and replay
  contracts in [`JOB-REPLAYABILITY.md`](../../../docs/requirements/platform/JOB-REPLAYABILITY.md).
- Terminal recovery paths follow
  [job replayability](../../../docs/requirements/platform/JOB-REPLAYABILITY.md#rules-for-new-jobs).

## Admission and mail

- Post-commit admission settles the API response, not worker completion. Canonical post
  create/update and URL-created service call sites await the queue-owned `BestEffort` admission
  facade after their mutation commits; topic creation's post-commit finalizer awaits its
  topic-created admission. They keep the committed mutation and report an enqueue failure once.
- Moderation summaries are marked after local send checks and before SES. A failed preference or
  suppression lookup retries without a mark; a definitive sending-rate rejection clears the mark;
  an unknown send outcome keeps it. A lost summary is accepted if execution stops or the mark
  acknowledgement is lost. Keep the queued period's timezone in the job.

## Transition matrices

- Effectful worker/RPC operations ship a filled-in transition matrix in their owning README
  (`job-queues` skill, references/transition-matrix.md). Financial (Stripe) operations also fill
  in the [financial variant](../../../docs/checklists/reference-financial-stripe-variant.md).
