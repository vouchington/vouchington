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
  flagged -- Yes --> action{communities.automod_action}
  action -- record_only --> done
  action -- review_queue --> review[Flag the review for moderators]
  action -- unpublish --> unpublish[Unpublish as automod unless platform_override_at is set]
```

### Classifier slots

The moderator evals rollout owner enables `moderator-evals.enabled` only after community evals
(#7866), slots (#7869) and quotas (#7870) are deployed together. Announce the change to moderators
first. No community gets a slot automatically. The default is off, so deploying the table leaves
existing dispatch unchanged and hides slot controls.

The homepage and community directory default to `sort=discovery`, which ranks by member count
plus `moderator-evals.discovery_boost` points for an active classifier slot. Trending adds the
same weight to its 30-day activity score. Both rankings refresh every five minutes. Explicit
member count, alphabetical and virtual subscription sorts keep their original ordering.
Each point has the weight of one member. The default is one point, configurable from zero to 100.
The displayed count stays unchanged. Slot changes, disabling the rollout and setting the weight
to zero take effect in discovery on the next successful refresh. Dispatch checks eligibility live.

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
