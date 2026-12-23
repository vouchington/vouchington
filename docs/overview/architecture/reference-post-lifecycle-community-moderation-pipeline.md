# Post / Comment Creation Pipeline reference

[Back to Post / Comment Creation Pipeline](post-lifecycle.md)

## Community Moderation Pipeline

Community moderation runs independently from the global clearance gate.

```mermaid
flowchart TD
  request[requestCommunityModerationRun in the publication transaction] --> row[classifier_run_requests row per content digest]
  row --> dispatcher[classifier-run-dispatcher after commit]
  dispatcher --> eligible{Still approved, unrejected and published with text?}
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
  action -- hold --> review[Return to the approval queue unless platform_override_at is set]
  action -- unpublish --> unpublish[Unpublish as automod unless platform_override_at is set]
```

### Hold

A hold clears the approval on the review row, records the action and the winning rule, and runs the
same publication effects as a removal, so feeds, search, counts and notifications drop the post. The
author sees it waiting for approval. Moderators see that automod held it, and the rule, in the
approval queue. Approving publishes it through the normal approval steps without another
classification of the same content. A post already waiting is left as it is.

A held post was public, so a community moderator or platform staff rejecting it is a removal: the
author gets the removal notice, finds it under My Removed Posts and can appeal it. An accepted appeal
publishes it again and records the reinstated text as approved, as reinstating from automod feedback
does. Rejecting a post that was never public gives no notice and no appeal.

A moderator's approval records the digest of the approved text, and a hold rule leaves that text
published. The approval's classification still runs, so a removal rule can remove the post. Approving
held text is the exception: that text is not classified again. Automatic approval at publish records
no digest, and an edit changes the digest, so both can be held.

Only the latest approval is recorded. An edit can therefore return a published post to text that
matched a hold or removal rule and that no moderator approved, for example held text A, approved edit
B, then A again. The stored results for A then apply without another paid classification, so the post
goes back to the queue, or is removed if the rule now removes.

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

To roll back, turn the same flag off and allow cached configuration to refresh. Existing allocations
remain stored. Verify that a new publication without a slot can run again. Once the rollout is
stable everywhere, the moderator evals owner removes the flag and the ungated dispatch path.

### When community moderation runs

| Trigger                                               | Condition                                       |
| ----------------------------------------------------- | ----------------------------------------------- |
| Post created in, or added to, a community (`add.mts`) | Approved on add, unless an administrator posted |
| Community review approved by moderator                | Always                                          |
| Platform override approves a publication              | Always                                          |
| Post content updated (entity listener)                | Only for an approved, published review row      |
| Post-created recovery                                 | A post whose creation work did not finish       |

The publication triggers write the request in the same transaction as the publication change. The
listener and recovery write it in a transaction of their own, which is safe to repeat because the
request is idempotent per content digest. Every trigger enqueues the shared dispatcher only after
commit, so a lost enqueue is recovered by the reconciliation sweep. A completed run is replayed
rather than re-applied, so a content digest never repeats its action.

---

## Notification Reconciliation

Post notifications are reconciled in two passes:

1. **After OpenAI moderation** (`enqueueReconcilePostNotifications`): first pass, before topic
   categories are known.
2. **After autotagger** (`enqueueNotificationReconcileForRelations`): second pass, after topics are
   tagged. Idempotent and debounced (60s TTL).
3. **On post delete** (`processPostDeleted`): final cleanup.

---
