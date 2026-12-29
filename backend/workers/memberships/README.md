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
