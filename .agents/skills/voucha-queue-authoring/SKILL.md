---
name: voucha-queue-authoring
description: Voucha GlideMQ queue conventions - packages, payloads, enqueues, workers, retries, schedules. Use when adding or changing anything under backend/queues, backend/workers, or an enqueue call.
---

# Voucha Queue Authoring

Load `glide-mq` and `queue-rules` first; they own the generic rules (priority kinds, shared
queues, ordering lanes, payload safety, replay, job IDs, backlog guards, schedulers, flows,
backfills, transition matrix). This skill holds Voucha's package, registry, and policy facts.

## Placement

- Update the domain queue/worker README, the
  [queue architecture notes](../../../docs/overview/architecture/queues/README.md), and, when
  applicable, the replayability matrix, scheduled/backfill registries, and placement policy.
- A queue of its own is listed in the
  [placement policy](../../../backend/modules/worker-queue-inventory/worker-queue-policy.json) and
  states why it exists in
  [`worker-queue-reasons.json`](../../../backend/modules/worker-queue-inventory/worker-queue-reasons.json);
  a test fails without the reason. A queue whose reason is "Not recorded" is a candidate to merge
  into `background`, not a precedent.

## Priorities, lanes, and the shared queue

- Task jobs use the queue's default priority; dispatchers, cleanup, recovery, and backfills use
  the dispatcher tier so they run behind the tasks they create.
- Register a domain in the [background queue registry](../../../backend/queues/background/config.mts)
  rather than adding a queue. Pause, retry, and stats are per domain, and pausing is a
  domain-control database field, not `Queue.pause()`.
- Classify external 429 and `Retry-After` through `@modules/queue-errors`.
- Ordering-key caps are read from DynamicConfig.
- Latency-critical person-watched work (login emails, upload finalization) gets its own queue.
- Work that a dispatcher recovers from PostgreSQL rows takes a task lane and a dispatcher lane on
  `background` (account lifecycle, OAuth exchange and topic merge do). This overrides `glide-mq`'s
  rule that transaction-triggered work gets its own queue; drop this line when
  jongleberry/ratchet-stack#347 settles that rule.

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
  (`glide-mq` skill, references/transition-matrix.md). Financial (Stripe) operations also fill
  in the [financial variant](../../../docs/checklists/reference-financial-stripe-variant.md).
