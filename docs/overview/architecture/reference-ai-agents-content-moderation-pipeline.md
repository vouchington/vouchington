# AI Agents reference

[Back to AI Agents](ai-agents.md)

## Content Moderation Pipeline

Posts flow through two moderation layers after creation:

```mermaid
flowchart TD
  post[Post created entity-listener] --> omni[OpenAI omni moderation]
  omni --> flagged{Flagged?}
  flagged -- Yes --> hidden[Hide or reject post]
  flagged -- No --> approved[Clearance approved]
  approved --> classifier[classifier-run-dispatcher]
  classifier --> labels[Label classifiers and local AI-generated detector]
  labels --> effects[Topic relations and relation votes]
```

Community prompt moderation, the second layer, is drawn in the
[community moderation pipeline](reference-post-lifecycle-community-moderation-pipeline.md).

### Deduplication

Community prompt work is deduplicated by post, content digest and rule. The post has one run request
per digest, and one live answer per digest and rule; asking a rule the other question
[keeps the old answer](reference-post-lifecycle-community-moderation-pipeline.md#the-question-a-rule-is-asked).
The request walks active prompts in bounded activation-order pages and fixes an upper position when
it starts, so new activations cannot prolong that traversal. Each page pins the exact rule texts and
questions it asks. A page whose pinned configuration already ran replays without another provider
call, and a changed upper position changes that configuration even when a page's rules are
unchanged. A rule that changes while its own page is being asked supersedes that run, which is asked
again. The community action waits until the final page and applies only when the traversal made a
new decision.

Approval requests no run, and text a person approved, restored or reinstated is not classified again.
A completed walk starts over only when an edit returns a post to text it checked, no
[stored match](reference-post-lifecycle-community-moderation-pipeline.md#hold) applies, and either a
rule has been added, reworded or moved to the other question since the walk finished, or a matched
rule changed that way between its page and the end of the walk. A rule that did not match, or was
added, while the walk was still running does not start it over. Review-queue moves, approvals and
removals made by rules are attributed to the `automod` system user.

Superseded input results have a different lifetime from current moderation decisions and moderator
evidence. A result becomes retention work when a newer decision displaces it; content edits and
evidence removal wake results whose earlier check was blocked. The cleanup keeps the newest
absolute and visible decisions, the current input, and linked evidence. It checks only due work,
so unchanged keepers do not make each daily pass grow with the history table. The daily
transparency release job computes closed-day cohorts from the source rows, well inside the source
retention window, and freezes those of disclosable size; a cohort too small to disclose drains
privately once its sources age out. Released aggregate disclosures remain immutable.

A vote, flag, or audit insert that races a committed source deletion may fail its foreign key.
Callers should treat that as a stale result target and resolve the current moderation decision.

### Community AI Agent Toggles

Built-in post label agents are global agent definitions, but communities decide whether each one is
active for their own posts. The global system user and label mapping are shared; only the
`community_id` × `agent_id` enablement row is community-specific.

Built-in community AI agents are disabled by default. Community owners and moderators can toggle
them on the moderation settings page or through the community API. The post classifier reads these
rows when it builds a community's label configuration.

`ai-generated` uses the local Rust `is-it-slop` detector rather than an OpenAI call. Its confidence
score and threshold are stored in `agent_moderations.results`.
