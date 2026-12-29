# Google Play active-source recovery

The hourly scheduler, operator trigger and immediate continuations use the same
single-concurrency ordering key. A dispatcher admits reconciliation jobs before
checkpointing. Only a successful nonterminal checkpoint queues a continuation.
It has a fresh queue ID and carries the expected cursor and frozen end. A retry
or delayed continuation that finds a different position exits without fan-out.
The hourly job resumes the stored position if continuation admission fails.

Each job scans 500 attached direct purchases by default, including skipped ones.
Reconciliation uses hourly per-source IDs. Verification shares execution leases
with other providers and delays rate-limited requests. Neither mechanism caps
the number of distinct eligible purchases checked per hour.

# Microsoft Store source recovery

The hourly dispatcher pages over existing sources. Each ordered source job carries only a
source ID. Multiple sources can share credentials, so ordering alone cannot protect a key
replacement. The worker reads the current pair from the primary, calls Microsoft outside
the transaction and compares both digests on write. It reads the pair again when admitting
verification.

| Event                                                   | Durable outcome                                       | Replay                                             |
| ------------------------------------------------------- | ----------------------------------------------------- | -------------------------------------------------- |
| Credentials unavailable or source gone                  | No change                                             | A later sweep checks again                         |
| Owner soft-deleted or purchase past the recovery window | Skip renewal and verification                         | Check eligibility again on admission               |
| Both keys have over ten days left                       | Admit verification with existing keys                 | Reuse pending verification                         |
| Both renewals validate and extend the pair              | Replace both keys atomically, then admit verification | Recheck dates after a crash                        |
| Client or another source changed the pair               | Discard stale result                                  | Verify the current pair                            |
| Temporary error or invalid response                     | Keep both keys and admit verification while usable    | Propagate the error to the worker                  |
| Explicit Store ID key rejection                         | Record the rejected digest and exclude that pair      | Resume when verification replaces the rejected key |
