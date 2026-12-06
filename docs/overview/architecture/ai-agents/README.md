# AI Agent Architecture

Agent packages live in `backend/agents/`; read the package for its contract. The
[AI platform overview](../ai-platform.md) owns shared classifier invariants, the provider boundary
and measurement, and [AI agents](../ai-agents.md) links the surrounding pipelines.

- Pick the simplest pattern that fits. Most agents are a single schema-constrained call through the
  model-provider layer.
- There is no shared tool loop. The one tool-using agent owns its bounded loop, and a decision that
  scores content belongs in a classifier instead.
- Agents that judge people or legal claims are advisory: drafts for disputes, appeals, reports and
  copyright intake never change state or reach a user without human approval. Agents whose output
  is low-stakes and reversible apply it directly: story-post summaries, conversation titles and the
  add-only autotagger topics.
