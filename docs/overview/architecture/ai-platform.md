# AI platform

Vouchington's fixed classifiers share one durable execution lifecycle. They separate the content being
classified from the candidates being judged, record decisions before applying effects, and reuse
the same receipt when unchanged work is delivered again. Focused recommendation and summary agents
remain separate from this classifier lifecycle.

## Decisions and subjects

[Structured decisions](structured-decisions.md) owns the Noul, Choice and Score primitives and
the explicit OpenAI, Gemini or OpenRouter transport selection. The transport makes one attempt and never
switches providers. Noul answers independent questions; Choice assigns probabilities to criteria
in one question; Score returns a native scalar decision. The
classifier call layer binds Noul questions or Choice criteria to
concrete candidates. It rejects Score because classifier persistence has no defined scalar
projection for it.

The **subject** is a post or RSS feed item. A **candidate** is a topic, community rule, story or
neighbor considered for that subject; it never replaces the subject in receipt identity. External
content is sanitized and wrapped before entering a prompt. Candidate bindings are explicit, and
every expected candidate must have exactly one valid answer.

| Classifier              | Scope and subject               | Outcome owner                                                                                    |
| ----------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------ |
| C5 post classifier      | Global, approved post           | Topic relations, relation votes and detected labels; no clearance, review or publication changes |
| C6 autotagger           | Global, post or RSS feed item   | Topic relations, without publication changes                                                     |
| C7 `autotagger-agent`   | Global, post or RSS feed item   | Bounded, add-only reasoning agent over topics paying users follow                                |
| C8 community moderation | Per community publication, post | Community rule flags and the strongest matched rule action                                       |
| C9 story clustering     | Global, RSS feed item           | Story membership, separate from summary generation                                               |

C6's completion transaction writes C7's durable request. C7 runs on the same shared lifecycle,
adds only topics C6 did not apply, and never overrides existing relations or changes publication.
Unlike C5, C6, C8 and C9 it is not a structured-decision classifier: it is a bounded tool-using agent on the
model provider layer that answers with facts only (topic ids
from its captured candidates), so it has no decision model, probability or threshold.

## Receipt, dispatch and recovery

Classifier runs owns one receipt identity:
`(classifier, subject, content hash, configuration hash)`, with community scope included where
applicable. C5 and C8 pin their candidates in that configuration, so a changed question set or
community prompt set changes the configuration hash and can mint a new receipt for unchanged
content. C6, C7, and C9 capture search results once at reservation; those captured sets stay
outside identity, so a later search result cannot mint a second receipt for unchanged content
and configuration.

All classifiers share one receipt table with per-entity subject foreign keys rather than a table per
classifier, so a new classifier is an adapter and a row. The table stays unpartitioned because a
unique index over a partitioned table must contain the partition key. Provider attempts are a
monotone counter on the receipt, not a child ledger, because the counter, the pre-reserved decision
batch and the billing hooks already bound spend per run.

```mermaid
flowchart LR
  Change[Subject lifecycle transaction] --> Request[Durable classifier request]
  Request --> Dispatch[Shared dispatcher]
  Dispatch --> Receipt[Reserve receipt and captured inputs]
  Receipt --> Execute[Lease and reserve provider attempt]
  Execute --> Decision[Persist complete decision atomically]
  Decision --> Complete[Apply effects and complete transaction]
  Complete --> After[Idempotent post-commit work]
  Sweep[Shared recovery sweep] --> Request
  Sweep --> Receipt
```

Lifecycle producers record requests in their own transaction and enqueue after commit. The
dispatcher checks readiness and reserves the run; a pending embedding leaves its request pending.
On a later moderation request, an edited active community rule, or one whose action now asks the
other [question](reference-post-lifecycle-community-moderation-pipeline.md#the-question-a-rule-is-asked),
changes the configuration key and
reserves a new receipt for unchanged post content; a rule edit alone does not reprocess every post.
The shared sweep recovers both a lost request enqueue and an unfinished run. All classifiers use
the same lease, reclaim, bounded attempt reservation and terminal-failure machinery; adapters supply
input construction and outcome application rather than another queue or receipt table.

The executor checks persisted outcomes before input building
or spend admission. Durable outcomes replay without another provider call. It revalidates current
content and configuration before spending; superseded work cannot apply stale effects. Completion
owns transactional effects, while idempotent post-commit hooks recover follow-on dispatches.

## Thresholds and failure behavior

Each decision retains its prompt version and effective lower/upper bounds. A stored candidate
also retains its threshold revision. Community-moderation results have no threshold revision, and
runtime-prefiltered topic and story results leave that revision unset while snapshotting the
prompt defaults.
Later configuration edits cannot reinterpret historical results. Topic application maps values
strictly outside those bounds to downvotes or upvotes; the inclusive interval is neutral. Story
membership and community flags have their own outcome rules, described in their owning pages.

Malformed, partial, duplicate or mismatched results fail closed. Provider failures do not invent
votes, labels, joins or moderation actions. Missing credentials, permanent rejection, spend-cap
parking and transient retry use the shared executor's explicit failure paths and attempt cap.

Community moderation accumulates matched rule IDs across new and replayed pages. At completion
it reads `community_agent_prompts.automod_action` for those active rules. Unpublish wins over
hold, hold over approve, then record only (the default). Posts waiting for approval are classified
too: approve publishes one, unpublish removes it from the approval queue, and hold leaves it
waiting. Approve has no effect on a published post. A match made against a rule's earlier wording or
question never acts. Hold returns a published post to the approval queue, so it is
hidden until a moderator approves or rejects it. A hold or removal applies only to the content that
was checked. Content a person approved, restored or reinstated is not classified and no rule holds or
removes it until it changes, so that decision stands. Being held is not a decision. A replay with no new decision has no effect. An edit can return a published
post to text whose classification already matched a hold or removal rule and that no moderator
approved. The content-changed listener then applies the rule's current action from the stored
matches, in one transaction and without a run; stored matches never approve. Action edits never trigger another classification and
never change existing posts by themselves. Current community
owners, moderators and administrators can set any rule's action. Only the author can edit text.
Combined edits require both permissions. Rule history records the editor and changed fields. Global C5, C6 and C7 remain record-only for publication: they never clear,
review or unpublish content. The community moderation service
owns completion-time permissions and effects.

## Provider and removal boundaries

Agents can select Anthropic, OpenAI or Gemini. `gemini.enabled` is on by default and
covers Gemini text generation, new batch submissions and classifier decisions (not embeddings).
While a developer has it off, those calls are rejected: live classifier runs end as
`client-unavailable`, community rule previews fail, and no other provider takes over. Turning it
back on does not re-run the ended runs. The switch leaves direct routes on their configured
provider (Anthropic by default) and preserves prompt revisions and overrides. Select Gemini
separately to send agents to it.

Fixed classifiers use Gemini Decision 2 through the structured-decision boundary, so backend and
worker tasks need `GEMINI_API_KEY`. The local C5
detector performs no provider call. Each prompt revision owns a model class and an optional
version. A blank version selects the newest priced release in that family at dispatch. Publish a
revision to change prompt text or its default model. During an outage a developer can set
`autotagger_agent_model_override` or `story_post_model_override` in `ai-model-routing` to
`openai/luna` for the newest priced release or `openai/luna:6` for a specific version.
Clear the override to restore the revision default. Each new run resolves its own model.
An autotagger lease keeps the same model through all turns.

C7 and story-post generation read their active revision from the primary database. Each call
records the revision and resolved model alongside the provider's actual model in the usage
ledger. The story post also records which revision and model produced its current summary.
A retry that only requeues moderation or embedding keeps the original attribution. Services
without versioned prompts, including appeal resolution, dispute resolution and report judgement,
use the developer's `ai-model-routing` setting.

### Publish an agent prompt

From the repository root with the target backend configured, inspect the active revision and
effective model. Use either `story-post` or `autotagger-agent` for both commands.

```sh
node backend/scripts/publish-agent-prompt.mts --agent story-post
node backend/scripts/publish-agent-prompt.mts --agent story-post --expected "$REVISION_ID" --file ./prompt.txt --model openai/luna --pin 6
```

Set `REVISION_ID` to the inspected `promptVersionId`. The file supplies the exact UTF-8 instructions,
including any trailing newline. Omit `--pin` to follow the newest priced release in the class.
The command validates the default model and atomically retires the specified active revision and
inserts its replacement. A 409 means the revision changed or is inactive. Inspect again before
retrying. Publication cannot reactivate a disabled prompt. To revert wording, publish the previous
text as another revision. Existing receipts keep their original IDs and models.

The returned `defaultSelection` is the revision default. Inspect again to check the effective
model while an `ai-model-routing` override is set.

## Evidence and measurement

D3's KPI is at most one billed model call per classifier scope, subject content version and
configuration, per community where applicable. Persisted decisions make retry and replay free of
another call. This is a receipt-level target, not a claim about queue job counts or exactly-once
remote billing: a crash after billing and before persistence can consume another capped attempt.

Tier lookup registration commits before the usage insert. A failed usage insert can leave an unused
tier lookup value without recording a call or affecting provider execution.

Measurement limits remain explicit:

- Replays have no durable counter, so replay frequency cannot be inferred from job counts.
- Crash-after-billing retries can exceed one call per receipt within the attempt cap.
- Community dry runs bill as `community-moderation-dry-run`, outside the per-receipt report.
- Subject foreign keys use `ON DELETE CASCADE`; deleting a subject removes its runs from later
  receipt reports even though usage remains in the ledger without that receipt attribution.
