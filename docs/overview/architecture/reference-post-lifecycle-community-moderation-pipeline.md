# Post / Comment Creation Pipeline reference

[Back to Post / Comment Creation Pipeline](post-lifecycle.md)

## Community Moderation Pipeline

Community moderation runs independently from the global clearance gate.

```mermaid
flowchart TD
  request[requestCommunityModerationRun in the publication transaction] --> row[classifier_run_requests row per content digest]
  row --> dispatcher[classifier-run-dispatcher after commit]
  dispatcher --> eligible{Published or waiting, unrejected, with text no person approved?}
  eligible -- No --> stop[Skip]
  eligible -- Yes --> covered{Slot gate off or active community slot?}
  covered -- No --> stop
  covered -- Yes --> prompts[Pin the community's active prompts]
  prompts --> any{Any prompts?}
  any -- No --> stop
  any -- Yes --> run[One provider call over every prompt]
  run --> record[Store agent_moderations rows]
  record --> flagged{Flagged by a prompt?}
  flagged -- No --> done[Done]
  flagged -- Yes --> action{Strongest matched rule action across all pages}
  action -- record_only --> done
  action -- approve --> approve[Approve a waiting post as automod; nothing for a published one]
  action -- hold --> review[Return to the approval queue unless platform_override_at is set]
  action -- unpublish --> unpublish[Unpublish as automod unless platform_override_at is set]
```

### Hold

A hold clears the approval on the review row, records the action and the winning rule, and runs the
same publication effects as a removal, so feeds, search, counts and notifications drop the post. The
author can still [open, edit and delete it](../../requirements/moderation/MODERATION-FLOWS.md#posts-a-community-has-not-published)
and sees that automod held it. Moderators see that automod held it, and the rule, in the
approval queue. Approving publishes it through the normal approval steps without another
classification of the same content. A post already waiting is left as it is.

A held post was public, so a community moderator or platform staff rejecting it is a removal: the
author gets the removal notice, finds it under My Removed Posts and can appeal it. An accepted appeal
publishes it again and records the reinstated text as approved, as reinstating from automod feedback
does. Rejecting a post that was never public gives no notice and no appeal.

A community moderator's approval, a platform staff approval or restore, an accepted appeal and an
automod feedback reinstate record the digest of the text they publish. While a post keeps that
digest it is not classified, and no rule holds or removes it: a person's decision on the content
stands. None of them requests a classification. An edit changes the digest, so the new text is
classified as usual. Automatic approval at publish records no digest, so that text is classified
and can be held or removed.

Only the latest approval is recorded. An edit can therefore return a published post to text that
matched a hold or removal rule and that no moderator approved, for example held text A, approved edit
B, then A again. The content-changed listener applies the winning rule's current action to A from the
matches stored on A's run request, in one transaction. It needs no run, classifier slot or provider,
and matches outlive classifier run retention, so A is never public while a worker catches up. A
replayed edit event changes nothing more. Text with no stored hold or removal match gets the usual run
request.

Only an edit does this. Post-created recovery and approval never apply stored matches, so changing a
rule's action leaves existing posts as they are until their content is edited.

### Posts waiting for approval

A post submitted to a community that requires approval is classified when it is submitted and when
its content is edited, so that rules can settle it without a moderator. The winner is chosen after
every rule has been checked.

| Winning rule | Published post                | Waiting post                                   |
| ------------ | ----------------------------- | ---------------------------------------------- |
| Record only  | Stays published               | Stays waiting                                  |
| Approve      | No effect                     | Published through the moderator approval steps |
| Hold         | Returns to the approval queue | Stays waiting                                  |
| Remove       | Unpublished                   | Leaves the queue; history keeps it             |
| No match     | Stays published               | Stays waiting                                  |

An approval is recorded as automod with the rule, in review history, the moderator log and Recent
actions, where moderators label it. It requests no further classification.

### The question a rule is asked

A rule's action decides what the model is asked about it. An Approve rule describes the posts to
approve, so it is asked whether the content clearly fits that description. Every other rule
describes what a post must not do, so it is asked whether the content clearly breaks it. The
classifier's prompt version owns the second wording; the first is in code and is the same for every
version. The live run, the rule's Test button and rule evaluations build the question the same way.

Each run pins the question with the rule text, and each stored match records both. Changing an
action between Approve and any other therefore supersedes a run in flight, and a match made with the
old question never approves, holds or removes a post. Changing between the other actions asks
nothing again. A saved evaluation case is frozen with its question; once the rule's action asks the
other one, new runs leave that case out, and take it again if the action changes back. Admission
compares the case's rule rows (`eval_case_community_rules`) with each rule's current action.
Admission, the case list and the set counts share that condition
([`case-eligibility.mts`](../../../backend/services/evals/case-eligibility.mts)), so a left-out case
is listed as not running and is not counted.

A match therefore does not always mark a problem: an Approve rule match says the post passed.
Moderation results, the staff moderation view, automod analytics, staff clearance and accuracy
vote training labels, and the wrong-flag estimate treat it that way. Automod review still lists
it, so moderators can label the approval.
A label on an approval judges the post (`true_negative` or `false_negative_candidate`). Analytics
review counts leave it out, while the Automod review page counts a wrong approval among the actions
marked wrong.

A stored answer is never turned into an answer to the other question. The new answer is recorded as
a new `agent_moderations` row and the old one is soft-deleted, so votes, training labels and
moderator actions stay on the answer they judged, and the new answer can be voted on and labelled
once. A configuration that already ran replays its stored run and records no new answer.

The write applies only while the post is still waiting, in the exact version that was checked (a
link post's link included), and the winning rule still approves with the wording it matched. It never
approves a post that a person decided on or escalated, that automod held, or that a platform
override, rejected clearance, ban, suspension or community restriction covers. A failed, partial or
missing result approves nothing. As with a moderator's approval, pending platform clearance does not
block the decision; readers see the post only once clearance approves it too.

The model reads the post's text, not its link. An edit that changes only the link asks nothing new,
and the post waits for a moderator.

A match made against a rule's earlier wording or question never acts. When an edit returns a post to
checked text and a rule was added, reworded or moved to the other question since, the text is
classified again.

A removed waiting post was never public. Its author finds it under My Removed Posts; a reinstate from
Automod review or an accepted appeal returns it to the queue, and platform staff restore publishes
it. A reinstatement that leaves a post waiting says so (`returned_to_queue`), and moderation history
records a hold marked `returned_to_queue`, not an approval.

### Classifier slots

`moderator-evals.enabled` defaults to on, so live community classification requires an active
slot from the first deploy and moderator evals are available. No community gets a slot
automatically. Turning the flag off stops slot enforcement and hides slot controls and moderator
evals.

Discovery and Trending apply `moderator-evals.discovery_boost` to communities with an active
slot. Setting it to zero disables the boost. Ranking changes appear at the next successful
scheduled refresh. Dispatch checks eligibility live.

Public counts and cursors omit the boost to avoid disclosing slot status. Continuations keep
the original public score so a refresh cannot move the page boundary when that score changes.
A change to the anchor’s boost can still shift the boundary.

When enabled, one moderator spends one slot for the whole community. Plus includes two and Pro
includes five by default. The dispatcher checks the allocation before selecting prompts. A worker
checks again when claiming a queued run. A lapsed membership stops covering the community and
another eligible moderator can take over. Global classifiers remain independent.

Archiving a community or losing moderator access deletes the slot. A claim that overlaps either can
still leave its row behind. That row enables nothing, does not count toward the moderator's limit, and
another moderator can replace it. A later claim by the same moderator deletes it when keeping it
would exceed their limit. Until then it works again, without a new claim, if that person regains
access or the community is unarchived.

To roll back, turn the same flag off and allow cached configuration to refresh. Existing allocations
remain stored. Verify that a new publication without a slot can run again. Once the rollout is
stable everywhere, the moderator evals owner removes the flag and the ungated dispatch path.

### When community moderation runs

| Trigger                                               | Condition                                           |
| ----------------------------------------------------- | --------------------------------------------------- |
| Post created in, or added to, a community (`add.mts`) | Approved or waiting, unless an administrator posted |
| Post content updated (entity listener)                | A published or waiting review row                   |
| Post-created recovery                                 | A post whose creation work did not finish           |

Submitting a post writes the request in the same transaction as the publication change. The
listener (unless stored matches apply, above) and recovery write it in a transaction of their own, which is safe to repeat because the
request is idempotent per content digest. An approval or restore by a person is not a trigger. Every trigger enqueues the shared dispatcher only after
commit, so a lost enqueue is recovered by the reconciliation sweep. A completed run is replayed
rather than re-applied. A content digest repeats its action only when an edit returns a published
post to it, as described under Hold.

---

## Notification Reconciliation

Post notifications are reconciled in two passes:

1. **After OpenAI moderation** (`enqueueReconcilePostNotifications`): first pass, before topic
   categories are known.
2. **After autotagger** (`enqueueNotificationReconcileForRelations`): second pass, after topics are
   tagged. Idempotent and debounced (60s TTL).
3. **On post delete** (`processPostDeleted`): final cleanup.

---
