# Structured decisions

`@modules/structured-decisions` is the provider-neutral boundary for native Noul, Choice, and Score
decisions. Seeded classifiers use OpenAI Decisions. The client also supports Gemini and personal
OpenRouter keys. Jev is available only through OpenRouter. Classifiers own candidate selection, persistence, thresholds and side effects.
The client validates the remote call and normalizes its result.

```mermaid
flowchart LR
  Caller[Classifier call layer] --> Client[Structured-decision client]
  Client --> OpenAI[OpenAI Decisions]
  Client --> Router[Personal OpenRouter]
  Client --> Gemini[Gemini Decisions]
  Gemini --> Decode
  OpenAI --> Decode[Strict decoder]
  Router --> Decode
  Decode --> Result[Typed results, native answers, and raw envelope]
```

Callers pass a concrete `{ provider, model }` to each classifier entry point. The active prompt
version determines the selection. A provider failure cannot trigger a switch to another model
because the decision thresholds are calibrated for a specific model. The seeded thresholds
were calibrated against Jev and carry over until recalibrated for OpenAI Decisions.

OpenAI Decisions runs at Standard and bills input only, so the ledger records zero output tokens.
The client makes one attempt per call. The
[billing hooks](../../../backend/agents/_shared/structured-decision-billing-hooks.mts) enforce
the spend cap and record billed responses outside the client. Local-only post classification
makes no provider call. Every returned answer must
match one requested ID and primitive, use valid probabilities, and completely cover the request.
Partial, malformed, duplicate, unknown, and non-normalized results reject as a whole.
Each normalized answer also retains its validated native provider fragment so the classifier layer
can persist one auditable response per candidate without copying the entire response envelope.

## Classifier persistence

A classifier fixes the primitive and candidate kind. Publish a new prompt version to change
its instructions, model class or optional model version. A blank version tracks the newest
priced release in the family. The
[model resolver](../../../backend/modules/model-providers/prompt-model.mts) rejects a selection
with no matching priced release.

A run pins the prompt version, provider and concrete model when it reserves work. That keeps
usage reports reproducible even when the same prompt version resolves to a newer model later.
The autotagger agent shares this run identity across its turns. It has no decision batch
because it returns topic IDs directly. Story-post generation also reads its active prompt
version and records that version and resolved model on its usage.

A stored candidate has one concrete `topic_id` or `story_id`. Generic call code chooses the entity
type rather than storing a polymorphic identifier.

A decision batch records one classified post or RSS item, prompt version, and global/community
scope. A caller may reserve its UUIDv7 batch and stored-candidate snapshots before the provider
call; an empty reservation is not a readable decision. A supplied shared system actor keeps
automation distinct from human votes, and the
score becomes that actor's vote on the subject's topic relation, never on a topic election. Exact
retries are no-ops because an equal relation vote is a no-op, and the caller's run lifecycle fences
a stale application. A story decision persists like any other, but stories have no vote domain,
so applying one as a vote rejects.

## Single-call preparation

The classifier-run lifecycle uses `prepareSingleCallClassifierDecision`. It sends every binding in
one request without inventing a
character, byte, or candidate-count estimate. It validates the configuration, bindings, provider
response, and complete candidate coverage, then returns the fully bound persistence input without
writing it. The classifier-run owner persists that input with its durable receipt transaction.

An oversized-context provider rejection remains an ordinary provider error for the caller's retry
policy; this path does not split or approximate the request. A transient failure follows the
caller's queue semantics, while a permanent provider rejection ends the run through its recorded
failure path.
