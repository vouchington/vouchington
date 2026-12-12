# Background worker

## Eval delivery and reconciliation

The `evals` domain on the shared I/O queue runs separately from production classification on
`ai_agents`. Its task payload contains only `evalJobId`. Every request gets a new ID, even if
the same person reruns the same set. A task can be admitted again once the previous delivery
finishes. The worker rechecks the request in PostgreSQL before calling a provider.

The `evals-reconcile` schedule and the operator trigger use the same dispatcher. Each minute,
one page of due requests enters the task lane, oldest due time first. The page defaults to 25
requests and caps at 250 in `paged-dispatch-work-config`. The dispatcher checks the shared
queue depth before reading a page. A claim pushes the due time forward so later ticks can
reach other requests. Each successful checkpoint records the next action and due time.

The `evals` and `evals:dispatcher` lanes have separate caps in `background-queue-config`.
Pausing the domain pauses both. The admin and moderator gates in `evals` start off and control
which requests can run. Expired work is cleaned up even when both gates are off.

| Failure mode                                     | Observable state                                 | Recovery                                                   | Replay guarantee                                 | Evidence                                                         |
| ------------------------------------------------ | ------------------------------------------------ | ---------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------- |
| Admission fails                                  | A due request remains in `eval_jobs`.            | The next tick re-admits it.                                | The request ID collapses concurrent deliveries.  | [Queue tests](__tests__/evals.test.mts)                          |
| Provider rejects a request                       | The runner sees a provider error.                | The runner records the failure or defers work.             | Only the current revision can checkpoint.        | [Execution tests](../../services/eval-runner/execution.test.mts) |
| Provider accepts a call and the checkpoint fails | The request is still marked `submitting`.        | After claim expiry, the runner records a provider failure. | The worker never resubmits this ambiguous call.  | [Runner](../../services/eval-runner/runner.mts)                  |
| Publication commits and the reply is lost        | Terminal history exists and the request is gone. | Replaying the task exits.                                  | Publication and request removal commit together. | [Queue tests](__tests__/evals.test.mts)                          |
| Retry or reconciliation                          | A saved batch ID identifies pending remote work. | Poll the saved batch.                                      | A newer claim fences old checkpoint writes.      | [Runner](../../services/eval-runner/runner.mts)                  |
| Claim expires                                    | The due time has passed.                         | A new worker increments the revision.                      | A stale worker cannot publish its result.        | [Job store](../../services/evals/job-store.mts)                  |
| Orphan cleanup                                   | An unfinished request is seven days old.         | A bounded cleanup removes it.                              | Late deliveries find no request.                 | [Job store](../../services/evals/job-store.mts)                  |
| Normal completion                                | History remains after the task finishes.         | GlideMQ removes terminal deliveries.                       | A later tick sees no request to admit.           | [Queue tests](__tests__/evals.test.mts)                          |
