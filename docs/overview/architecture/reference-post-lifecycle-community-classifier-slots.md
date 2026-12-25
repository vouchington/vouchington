# Community classifier slots

[Back to the Community Moderation Pipeline](reference-post-lifecycle-community-moderation-pipeline.md)

## Classifier slots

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
