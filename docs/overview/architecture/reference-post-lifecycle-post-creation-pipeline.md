# Post / Comment Creation Pipeline reference

[Back to Post / Comment Creation Pipeline](post-lifecycle.md)

## Post Creation Pipeline

`createPost()` writes the post, its related rows and its revision in one transaction and returns. After
commit, `enqueueOnPostCreated()` queues one `processPostCreated` job, which runs some creation steps
itself and queues others as separate jobs. Those separate jobs retry without affecting each other.

### Admin-created posts

- `createPost()` records an `approve` clearance change for admin-created posts
- Recovery reads the immutable clearance marker written at creation; it never treats a later role
  grant as creation-time bypass.
- Moderation, spam detection, community moderation and the post classifier's label run are skipped;
  tagging and the other creation jobs still run
- Later content edits still reset clearance to `pending` and use the normal update pipeline
  ([which edits reset](../../requirements/moderation/MODERATION-FLOWS.md#editing-a-decided-post))

### Link source provenance

- Link creation records the submitted raw URL in `posts.creation_source_url_id` within the post
  transaction, separately from the editable post-to-URL relation.
- Recovery uses that immutable column to crawl both the raw source and its canonical URL. Vote or
  relation removal cannot erase a submitted URL's required create-time crawl. A null creation
  source has no recovery provenance, even when a positive editable relation exists. Recovery also
  safely re-enqueues every link post's canonical URL; the crawl queue deduplicates that work.

### Clearance Gate

Automatic clearance waits until both the OpenAI moderation and the spam check are done. Both workers
call `checkPostClearance()` when they finish, and whichever finishes second makes the transition. An
approval then requests the post's classifier runs.
