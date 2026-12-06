# Post / Comment Creation Pipeline reference

[Back to Post / Comment Creation Pipeline](post-lifecycle.md)

## Comment-Specific Behavior

Comments use the same `createPost()` path and the same post-classifier dispatch after clearance approval, so label classifiers
such as the `politics-averse` label run on comments without a separate comment-only pipeline.

---

## Post Update Pipeline

```mermaid
flowchart TD
  update[processPostUpdated] --> changed{Content changed?}
  changed -- Yes --> reset[Reset clearance to pending]
  changed -- Yes --> spam[Enqueue spam detection]
  changed -- Yes --> community[Request a community moderation run when approved]
  community --> dedupe[Deduplicate by content SHA]
  changed -- No --> skip[Keep existing clearance]
  update --> omni[Enqueue OpenAI omni moderation]
  update --> mentions[Enqueue post mentions]
  update --> comment[Refresh comment ancestor metrics]
  update --> review[Refresh review rating stats]
  update --> sitemap[Update sitemap when eligible]
  update --> cache[Invalidate post cache]
  update --> metrics[Refresh metrics cache]
```

> **Note:** Post revisions are tracked synchronously inside the `updatePost()` transaction via `createPostRevision()`, not via the entity-listeners queue.

---
