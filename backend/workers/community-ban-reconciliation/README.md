# Community ban reconciliation

The ban and admission transactions write independent events to `community_ban_reconciliations`.
A ban can notify `background` after commit for prompt processing. A minute-by-minute
schedule also drains the outbox, with one event processed per job delivery. Both the schedule
and the operator backfill can resume after a deploy, queue loss, or exhausted job attempts.

The targeted task and retained sweep share the `community-ban-reconciliation` lane capped at
one across replicas. The sweep applies the oldest event itself, so a separate dispatcher lane
would allow two events to run at once. FIFO takes precedence over task and dispatch priorities
within this lane. Ranked jobs can wait up to five seconds for promotion.

| Transition                   | Durable state                                         | Recovery                                                     |
| ---------------------------- | ----------------------------------------------------- | ------------------------------------------------------------ |
| Ban or admission rolls back  | Its event rolls back with it                          | No work is due                                               |
| The writer commits           | The outbox contains the pair to check                 | The sweep recovers missed notifications                      |
| The worker runs              | Membership removal and event deletion commit together | A failure before commit leaves the event pending             |
| The worker replays an event  | A consumed event is absent                            | Replay has no effect                                         |
| The ban is lifted or expired | The active-ban condition fails                        | The worker consumes the event and leaves membership in place |

An admission whose write sees a committed ban fails before granting membership. For overlapping
writes, the later transaction leaves an independent event even when the earlier event has already
been consumed. When an admission commits before its removal, invite and application decisions
remain part of the admission transaction and the worker can revoke the resulting membership.
