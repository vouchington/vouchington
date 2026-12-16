# Background worker

## Eval delivery and reconciliation

The `evals` domain on the shared I/O queue runs separately from production classification on
`ai_agents`. Its task payload contains only `evalJobId`. Every request gets a new ID, even if
the same person reruns the same set. A task can be admitted again once its previous delivery
finishes. The worker rechecks the request in PostgreSQL before calling a provider.

Two independent background jobs use separate ordering keys. Each handles at most
`evals.expiry_batch_size` cases per delivery (default 100, maximum 1000).

- Hourly, `evals-repair-sources` checks one descending page of unmarked source references.
  It copies deletion times from posts and RSS items. The same SQL statement
  saves the last scanned ID in `eval_case_repair_cursors`. A short or empty page clears the
  boundary so the next run starts at the newest case.
- Daily, `evals-expire-cases` removes the oldest cases whose sources were deleted at least
  90 days ago. It runs even when a repair pass is incomplete. Neither job enqueues another page.

| Event                                        | Recovery                                                                                         | Test evidence                                                                |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| Repair fails before commit                   | The statement rolls back both markings and cursor. The next tick starts from the saved boundary. | [Cursor and source updates](../../services/evals/migration.test.mts)         |
| Repair commits and the boundary case expires | The next tick uses the stored ID even after the case is gone.                                    | [Late captures on successive pages](../../services/evals/migration.test.mts) |
| Repair still has work                        | The expiry lane prunes independently.                                                            | [Independent deliveries](./__tests__/evals.test.mts)                         |
| Prune delivery repeats after commit          | Another bounded batch can be removed. Each case must meet the cutoff.                            | [Successive batches](../../services/evals/migration.test.mts)                |

Reader joins enforce redaction and the replay cutoff even before repair. Before deleting
a post or RSS item physically, preserve its deletion time in the purge transaction.
The fixture purge helper `detachEvalSourcesForPurge` detaches cases in bounded statements.
The foreign keys prevent a purge from silently losing the timestamp.

The `evals-reconcile` schedule and the operator trigger use the same dispatcher. Each tick
admits a page of due requests, oldest due time first. The dispatcher checks the shared
queue depth before reading a page. `paged-dispatch-work-config` controls both limits.
A claim pushes the due time forward so later ticks can reach other requests. Each successful
checkpoint records the next action and due time. A ready Decisions page immediately queues
its continuation on the same lane with the claim revision in the delivery ID. If admission
fails, the due request remains visible to the sweep. The sweep owns task retries because an
immediate queue retry would find the preceding claim still active.

The `evals` and `evals:dispatcher` lanes have separate caps in `background-queue-config`.
Pausing the domain pauses both. The admin and moderator gates in `evals` start off and control
which requests can run. With both gates off, only overdue jobs with outstanding paid
receipts can run, solely to reconcile usage. Cleanup still removes other expired jobs.

| Failure mode                                       | Observable state                                 | Recovery                                                                                                      | Replay guarantee                                                                         | Evidence                                                                                                          |
| -------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Admission fails                                    | A due request remains in `eval_jobs`.            | Return its ID and let the next tick admit it.                                                                 | The ID collapses duplicate deliveries.                                                   | [Queue tests](__tests__/evals.test.mts)                                                                           |
| Provider rejects a request                         | The runner receives a provider error.            | Record the failed attempt.                                                                                    | Only the current revision can checkpoint.                                                | [Execution tests](../../services/eval-runner/execution.test.mts)                                                  |
| Gemini batch submission loses its receipt          | `submitting` retains pending request IDs.        | After claim expiry, look up the Vertex batch by display name. Retry empty lookups until the receipt deadline. | Checkpoint the recovered batch ID before polling. Never resubmit an ambiguous paid call. | [Lost submission test](../../services/eval-runner/gemini.test.mts)                                                |
| A pilot or a non-Gemini batch loses its checkpoint | The request is still marked `submitting`.        | After claim expiry, record a provider failure.                                                                | The worker does not resubmit the ambiguous call.                                         | [Interrupted pilot test](__tests__/evals.test.mts)                                                                |
| Publication commits and the reply is lost          | Terminal history exists and the request is gone. | Replaying the task exits.                                                                                     | Publication and request removal commit together.                                         | [Publication tests](../../services/evals/runs.test.mts)                                                           |
| Retry or reconciliation                            | A saved batch ID identifies pending remote work. | Poll the saved batch.                                                                                         | Reuse the receipt when polling resumes.                                                  | [Pending batch test](../../services/eval-runner/runner.test.mts)                                                  |
| Claim expires                                      | The due time has passed.                         | A new worker increments the revision.                                                                         | A stale worker cannot publish its result.                                                | [Claim tests](../../services/evals/runs.test.mts)                                                                 |
| Orphan cleanup                                     | The request is older than its retention window.  | Cleanup skips outstanding paid receipts.                                                                      | Late deliveries find no request.                                                         | [Expiry test](__tests__/evals.test.mts)                                                                           |
| Normal completion                                  | History remains after the task finishes.         | GlideMQ removes terminal deliveries.                                                                          | Replaying the request makes no new provider call.                                        | [Pilot replay test](../../services/eval-runner/runner.test.mts) and [retention options](__tests__/evals.test.mts) |
