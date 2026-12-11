# Notifications workers

## Post proof expiry

The five-minute schedule scans pending, unanswered deadlines in ascending deadline and report ID order. Each page carries the original evaluation time into its continuation. The worker rechecks the request and post under the post writer lock. Removal and report resolution commit together.

| Transition                                                     | What persists                                                                       | Recovery                                                                                                                                          |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| A page fails before queuing its continuation                   | Any earlier removals on that page stay committed                                    | The page retries from its incoming cursor. Committed removals are already resolved.                                                               |
| A page queues its continuation and an expiry on the page fails | Later pages can advance independently. The failed request stays pending.            | The parent retries from its incoming cursor and can enqueue the same continuation again. Every expiry rechecks the pending report before writing. |
| A post has a legal hold or an independent removal              | The worker leaves the report pending and advances past it on the current traversal. | After the hold is released or the post restored, the next scheduled traversal can select the report again if it is still unanswered.              |
| A continuation is lost or exhausts retries                     | Pending reports and deadlines remain in PostgreSQL.                                 | The next scheduled run starts a new traversal from the beginning.                                                                                 |
