# Notifications workers

## DSA statement replay

The worker checks the provider URL and token before claiming a replay. If either is missing, it returns `configuration_missing` without recording an attempt. The scheduled sweep can enqueue the pending submission once configuration is restored.

## Post proof expiry

The five-minute schedule scans pending, unanswered deadlines in ascending deadline and report ID order. Each page carries the original evaluation time into its continuation. The worker rechecks the request and post under the post writer lock. Removal and report resolution commit together.

| Transition                                                     | What persists                                                                       | Recovery                                                                                                                                          |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| A page fails before queuing its continuation                   | Any earlier removals on that page stay committed                                    | The page retries from its incoming cursor. Committed removals are already resolved.                                                               |
| A page queues its continuation and an expiry on the page fails | Later pages can advance independently. The failed request stays pending.            | The parent retries from its incoming cursor and can enqueue the same continuation again. Every expiry rechecks the pending report before writing. |
| A post has a legal hold or an independent removal              | The worker leaves the report pending and advances past it on the current traversal. | After the hold is released or the post restored, the next scheduled traversal can select the report again if it is still unanswered.              |
| A continuation is lost or exhausts retries                     | Pending reports and deadlines remain in PostgreSQL.                                 | The next scheduled run starts a new traversal from the beginning.                                                                                 |

## Copyright cache purge

A copyright action writes a row in `copyright_notice_cache_purge_work_items` in the same commit as
its completion or restore denial. The action run makes the first attempt, and the five-minute
`purges` reconcile stage retries due rows. A claim counts the attempt, takes a 5 minute lease, and
moves the next attempt back by 1 minute, doubling to 1 hour, with no attempt limit. The stage keeps
its start time as the due cutoff across continuations; the lease and delay use the database clock.

Evidence paths are relative to `backend/`: **H** is
`workers/notifications/processors/copyright-action-reconcile.hardening.test.mts`, **C** is
`services/copyright-notices/retention-case-purge-cache-purge.test.mts`.

| Failure mode                                                  | Detectable state                                                              | Recovery                                                      | Idempotency guarantee                                | Evidence                                                                     |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------- |
| Dispatch failure: the first attempt or a stage job never runs | Row with `attempt_count = 0` and no lease                                     | The next scheduled stage run selects it                       | The row, not a queue job, owes the purge             | H, past the attempt limit                                                    |
| Provider non-consumption: Valkey or the CDN rejects the purge | `last_error_message` set, no lease, later `available_at`; the stage job fails | A later stage run, after the delay                            | Purging is repeatable                                | H, past the attempt limit                                                    |
| Provider acted, completion write lost                         | `completed_at` null with a lease                                              | Reclaimed once the lease and delay pass; purges again         | Purging is repeatable                                | H, process stops before the first attempt completes (stops before the purge) |
| Completion committed, reply lost                              | `completed_at` set                                                            | None needed; never selected again                             | A claim requires `completed_at IS NULL`              | H, past the attempt limit                                                    |
| Retry, duplicate run, or lost continuation                    | Unleased due row                                                              | Each stage run starts from the front of the due set           | The claim is one conditional update, so one run wins | H, past the attempt limit                                                    |
| Lease expiry, including a stale attempt that reports late     | `lease_expires_at` passed                                                     | Another attempt claims with a new `lease_token`               | A result is recorded only by the current token       | H, late claim and late report                                                |
| Orphan cleanup: the case is purged                            | Case purge blocked while a row is owed                                        | Rows cascade with the action work item once all are confirmed | The blocker and the delete share the case lock       | C                                                                            |
| Normal terminal removal                                       | `completed_at` set                                                            | Retained until the case purge cascades it                     | Not applicable                                       | C                                                                            |
