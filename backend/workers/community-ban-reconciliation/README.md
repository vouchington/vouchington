# Community ban reconciliation

The ban and admission transactions write independent events to `community_ban_reconciliations`.
A ban can notify `background` after commit for prompt processing. A minute-by-minute
schedule also drains the outbox, with one event processed per job delivery. Both the schedule
and the operator backfill can resume after a deploy, queue loss, or exhausted job attempts.

The targeted task and retained sweep share the `community-ban-reconciliation` lane capped at
one across replicas. The sweep applies the oldest event itself, so a separate dispatcher lane
would allow two events to run at once. FIFO takes precedence over task and dispatch priorities
within this lane. Ranked jobs can wait up to five seconds for promotion.

| Transition                                   | Durable state                                                     | Recovery                                                                                        |
| -------------------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Ban or admission rolls back                  | Its event rolls back with it                                      | No work is due                                                                                  |
| The writer commits                           | The outbox contains the pair to check                             | The sweep recovers missed notifications                                                         |
| The worker removes a member                  | Membership removal and event deletion commit together             | A failure before commit leaves the event pending                                                |
| The worker removes a moderator               | Removal and classifier slot release commit; the event is kept     | A crash or failed prompt cleanup admission leaves the event pending                             |
| Prompt cleanup is admitted                   | The event is deleted afterwards                                   | A crash before the delete admits the cleanup again if prompts are still allocated               |
| Prompts remain without a community role      | The event is kept until cleanup is admitted                       | This also covers a direct ban whose own cleanup admission failed                                |
| The worker replays an event                  | A consumed event is absent                                        | Replay has no effect                                                                            |
| The ban is lifted or expired                 | No membership is removed                                          | Prompts still held without a moderator or owner role are cleaned up; then the event is consumed |
| The prompt cleanup job fails after admission | The `processCommunityAgentPromptsDeactivated` job is in the queue | The queue's failed job; the reconciliation event is already gone                                |

The cleanup removes a `member` or `moderator`, never an `owner`. `updateMemberRole` refuses to
promote a user with an active ban to either role: the cleanup would undo a moderator promotion and
would never remove an owner. Ownership transfer does not check bans.

Allocated prompts are cleaned up when the worker removes a moderator, or when their creator has no
active `moderator` or `owner` membership and is not a site administrator. Administrators may create
and allocate prompts without a community role. So if an administrator's moderator removal commits
and the admission then fails, the retry leaves their prompts allocated.

An admission whose write sees a committed ban fails before granting membership. For overlapping
writes, the later transaction leaves an independent event even when the earlier event has already
been consumed. When an admission commits before its removal, invite and application decisions
remain part of the admission transaction and the worker can revoke the resulting membership.
