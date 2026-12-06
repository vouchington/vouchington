# Structured decisions

`@modules/structured-decisions` is the provider-neutral boundary for native Noul, Choice, and Score
decisions. OpenAI Decisions (`gpt-6-luna`) is the provider seeded classifiers use. Direct TypeSafe
System One remains a transport, and it has no deployed API key, so a classifier reconfigured to it
fails before a request. Later classifier work owns candidate selection, persistence, thresholding, and
side effects; this module owns only a strict remote call and normalized result.

```mermaid
flowchart LR
  Caller[Classifier call layer] --> Client[Structured-decision client]
  Client --> OpenAI[OpenAI Decisions]
  Client --> TypeSafe[TypeSafe System One]
  OpenAI --> Decode[Strict decoder]
  TypeSafe --> Decode
  Decode --> Result[Typed results, native answers, and raw envelope]
```

Callers explicitly select one transport, and each classifier entry point takes the same
`{ provider, model }` shape as the model-backed agents: `provider` is the transport (`openai`
or `typesafe`) and `model` is the decision model, both read from the classifier row,
which stays their single source because its thresholds are calibrated per model
(`StructuredDecisionModelSelection`). Switching providers is a configuration change, never a
runtime failover: answering with Jev after an OpenAI failure would apply thresholds calibrated for
another model. The seeded thresholds were calibrated against Jev and carry over until they are
recalibrated for `gpt-6-luna`. OpenAI offers no flex tier for Decisions, so requests run at
Standard; Decisions bills input only, so the ledger records its output tokens as zero. The
client makes exactly one attempt per call and never
retries; optional `beforeAttempt`/`onBilledResponse` hooks let a caller
record billed usage and enforce a spend cap without this module ever importing a billing service
itself. `@agents/_shared/structured-decision-billing-hooks.mts` owns that reusable composition for
agent callers; `@agents/post-classifier` uses the provider and model of the active classifier prompt
version row in the post-classifier worker for remote candidate sets. Local-only post-classifier work makes no provider
wired into a queue dispatch. Every returned answer must
match one requested ID and primitive, use valid probabilities, and completely cover the request.
Partial, malformed, duplicate, unknown, and non-normalized results reject as a whole.
Each normalized answer also retains its validated native provider fragment so the classifier layer
can persist one auditable response per candidate without copying the entire response envelope.

## Classifier persistence

Classifier configuration is deliberately independent of `agents`: a classifier fixes its primitive
and candidate kind, while immutable prompt versions record the provider/model and instruction
revision used for a decision. A stored candidate has one concrete `topic_id` or `story_id`; generic
call code chooses the entity type rather than storing a polymorphic identifier.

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
