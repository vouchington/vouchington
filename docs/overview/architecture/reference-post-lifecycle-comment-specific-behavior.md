# Post / Comment Creation Pipeline reference

[Back to Post / Comment Creation Pipeline](post-lifecycle.md)

## Comment-Specific Behavior

Comments use the same `createPost()` path and the same post-classifier dispatch after clearance approval, so label classifiers
such as the `politics-averse` label run on comments without a separate comment-only pipeline.

---

## Post Update Pipeline

`updatePost()` writes the revision in its own transaction and resets clearance only when the content
changes; see
[Editing a decided post](../../requirements/moderation/MODERATION-FLOWS.md#editing-a-decided-post). A
changed text gets new OpenAI moderation and spam checks and, if published or waiting in a community, a
community moderation run per content digest.
