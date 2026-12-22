# Athena retention on psql

The initial daily cleanup seeds one Firehose table job using the daily job's UTC timestamp.
Each `continueAthenaRetention` job checks `data-retention-config.athena_cleanup_enabled`
before submitting its DELETE and before handing off. Disabling it leaves an active query running.
The separate serial ordering key and lower priority let unrelated psql tasks run between tables.

| Transition                          | Effect                                                              | Recovery                                                                                                     |
| ----------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Daily seed or same-day rerun        | Queue the first unattempted table for that UTC date.                | A live job owns its date and table ID.                                                                       |
| Invalid table or date               | Reject before SQL.                                                  | Correct the producer.                                                                                        |
| Disabled or missing configuration   | Stop without a successor. Report missing Athena configuration once. | After enabling or configuring, rerun the daily job.                                                          |
| DELETE succeeds, fails or times out | Report errors, then mark the table attempted in queue Valkey.       | Before the mark, retrying the same strict cutoff is safe. Failed tables are eligible next day.               |
| Attempt recorded                    | Await admission of the next table, or finish at the last one.       | A retry repairs a missed enqueue. A live successor deduplicates it and progress suppresses stale deliveries. |

Attempt records expire 48 hours after the latest mark. If queue state is lost or a chain stalls
past expiry, the next enabled daily sweep covers all still-expired rows. A submitted query may
commit even if the worker loses its response.
