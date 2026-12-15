# Gemini Embeddings

Voucha uses Vertex AI Gemini Embedding 2 for search queries and stored document vectors. Query
embeddings need an immediate response, while document embeddings can be generated asynchronously.
Online work serves queries; entity changes first reuse an existing document vector, then enter the
batch pipeline when no vector is available. Background reconciliation discovers work missed by
entity-triggered enqueueing.

## Processing paths

```mermaid
flowchart LR
  S[search query] --> O[online Vertex request]
  O --> Q[query vector]
  E[entity change] --> W[background worker]
  W --> C{cached document vector?}
  C -->|yes| U[store document vector]
  C -->|no| B[batch creation]
  B --> G[GCS input and Vertex batch job]
  P[scheduled reconciliation] --> G
  G --> R[validate and apply output]
  R --> U
  Q --> M[compare query and stored vectors]
  U --> M
```

Text entities share a recomputable cache keyed by a framed identity of the full canonical title and
body. The identity is separate from the bounded prompt sent to Vertex: title and body are composed
with the model's required prefix, then sampled against an estimated-token budget with margin. The estimator is approximate rather than
Google's tokenizer, so this budget does not guarantee staying below the model's actual token limit.
Provider truncation is accepted and recorded so multilingual documents can complete despite that
estimation gap; canonical identities still cover the full unsampled document. Image inputs use their
own source identity. Batch output is matched to the submitted manifest, and entity writes compare
the submitted identity with the current entity identity before applying a result. This prevents a
job from overwriting newer content or applying an output to the wrong entity.

Online `embedContent` and batch prediction both use `aiplatform.us.rep.googleapis.com`, the US
multi-region host listed in Google's [Vertex AI locations
reference](https://docs.cloud.google.com/gemini-enterprise-agent-platform/resources/locations). The
[online embedding API reference](https://docs.cloud.google.com/gemini-enterprise-agent-platform/reference/rest/v1/projects.locations.publishers.models/embedContent)
documents the online operation. The [Gemini embedding batch
guide](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/embeddings/batch-prediction-genai-embeddings)
shows the `us-` prefix (`us-aiplatform.googleapis.com`) for batch jobs, but that host returns
Google's generic HTML 404 for `locations/us/batchPredictionJobs`. The `.us.rep` host serves it.

Batch inputs, submitted manifests, and provider outputs must remain available in Cloud Storage for
at least seven days and longer than the configured provider-job and ingestion-retry lifetimes. This
retention is an infrastructure invariant: the application does not enforce bucket lifecycle
configuration.
The worker pins each output shard to its listed generation and downloads it once per attempt.
It stages decoded JSONL and the manifest in a private directory.
Vurst validates the full batch and writes binary COPY files of up to 1,000 rows. Only then
does the worker open transactions and apply those files in order. It removes the directory
on success or error.

Size ephemeral storage for decoded JSONL, the manifest and binary files across concurrent
ingestions. The free-space check is per attempt and does not reserve space against other workers.
Persisted row counts and fixed byte and line limits bound the work. Dynamic configuration
can lower the admitted row count.

When ingestion exhausts its queue attempts after provider success, the batch fails and keeps
its membership until terminal batch retention. Each membership records the entity's paid failure
count and next eligible time. The default cooldown starts at 24 hours and doubles on subsequent
paid failures, up to seven days. Dynamic configuration caps the count and delay. The count uses
retained membership history. Validation can reject a whole output before identifying the bad
record, so each member of that submission backs off independently. Pending scans can still pick
other entities, and they reconsider missing embeddings once their cooldown expires. Idempotent
hash-keyed writes make repeated deliveries harmless. Membership suppresses duplicate work on
a best-effort basis. The configured total batch lifetime also retires successful output
abandoned by a crashed or stalled worker; it does not cancel an already completed provider job.
The existing daily data-retention sweep expires recomputable shared
cache rows in bounded pages while entity vectors remain stored inline. If submission returns without a receipt, reconciliation checks the deterministic
provider display name before another paid submission is considered.

## Runtime identity

Both local and deployed calls use AWS workload identity federation. The standard AWS credential
chain supplies the AWS identity; Google STS exchanges its signed identity assertion and IAM issues
a short-lived service-account access token. The application does not use Google application
default credentials or a Google service-account key.

See the private infrastructure runbook for environment-specific identity setup.

## Duplicate detection

The spam similarity probe has a fixed bound of `LIMIT 10` nearest eligible posts. PostgreSQL
needs the literal top-k to cost the HNSW walk in generic plans. With a bound parameter it can
instead sort a primary-key range ([#5983](https://github.com/vouchington/vouchington/issues/5983)).

The separate `spam-detection-work-config.embeddings_similarity_max_scan_tuples` setting controls
how far the iterative scan can search when author and date filters discard candidates. Its default
and hard maximum are defined in
[`work-limits.mts`](../../../backend/services/spam-detection/work-limits.mts). The EXPLAIN row
budget uses that maximum.

The tuple budget is approximate. pgvector can stop expanding the search earlier if it reaches
the memory limit (`work_mem` × `hnsw.scan_mem_multiplier`). Raising the tuple budget alone
won’t extend a scan that already hits that limit.
