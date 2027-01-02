# API Design Decisions

Routes, request schemas and limits are read from `backend/api/**` and the generated request
contracts. This page records only the decisions code cannot show.

## Route helpers

- Status precedence is deliberate: the rate limiter's 429 (also for anonymous callers) comes before
  the 401, then the signature error, then suspension. The limiter charges while the user is
  fetched, so they are one serial step.
- Authorization runs before the limiter, so forbidden requests are not charged.
- Request validation runs through the generated contract, so a malformed body is a 422 and never a 500.

## Community application forms

Before enabling saves, update REST and MCP callers together. Read the form with authenticated
GET `/api/v1/communities/:idOrSlug/application-questions` or the `read_application_questions`
option of `read_community_moderation`. Keep the opaque `revision` with that draft. Send it as
`expected_revision` to PUT or `set_application_questions`, even to clear the form. Use the
revision returned by each successful write for the next edit. Reopen existing drafts without
a revision for comparison before saving. The prelaunch contract rejects unversioned writes.

On 409 `COMMUNITY_APPLICATION_QUESTIONS_CHANGED`, preserve edits, read the latest form and
ask the owner to compare and decide again. Never attach the newer revision to an old submission
automatically. Question and option limits are separately configured and can change.

## Evaluation sets

POST `/api/v1/evals` accepts `classifier` for a classifier set. Only this form accepts
`communityId`, which selects the community moderation classifier. Administrators can instead
send `graderKind` alone. The server binds each grader to its seeded prompt family.

POST `/api/v1/evals/:setId/cases` takes `source`, `priority`, `required` and `candidates`.
Send an empty candidate array for live capture. The authorized set determines what gets frozen.

| Grader         | Live source              | Expected labels                                                                                                                               |
| -------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `story_choice` | `rss` feed item          | One frozen key such as `story:<id>` or `none`. Omit to use current membership. A missing current story in the slate needs an explicit answer. |
| `story_post`   | `story` or linked `post` | Empty array. The judge checks the generated post against frozen articles.                                                                     |
| `topics`       | `post` or `rss`          | Array of topic IDs from the captured candidates.                                                                                              |

Custom fixtures supply their own candidates and explicit labels. Story posts take a title and
optional `publishedAt` instead of a body. Community cases retain the existing post and custom
classifier workflow, including pilot admission.

## Response patterns

Submitting an RSS feed returns a pending, user-owned import with a status URL. The URL is also the
polling contract for MCP. Feed validation, including HTML discovery, runs in workers; the crawler
persists its outcome before resuming the import row. A client uses the returned feed ID only after
the row completes. This keeps request latency independent of remote feed hosts.

- Never return a raw entity or raw array at the top level. Wrap single entities, and wrap lists as
  `{ results, page_info }`.
- Entity payloads carry no nested election summaries or raw vote aggregates. Elections are
  top-level sidecar maps keyed by entity id, fetched through the cached batch helpers.
- Streamed lists return refs only in `results[]`; entity payloads stream in separate keyed maps.
  Empty responses keep the same top-level fields.

## Enumeration and disclosure

- Missing and not-owned private resources return 404, so ids cannot be probed.
- Passkey sign-in failures are one generic 401 for unknown credential and failed verification.
- Rate-limited attribution calls silently succeed so limits are not an oracle.
- Post creation rejections never reveal quota thresholds, Safety policy, or moderation state.
- Topic deletion is unsupported on purpose; merges are the only way to retire a topic.
- The staff reply to a copyright counter-notice is intentionally not replay-safe, so staff are
  never led to believe a repeated action succeeded.

## Federation and OAuth

- ActivityPub discovery, actor and WebFinger routes and the Bluesky client-metadata route are
  anonymous by design and skip the session preamble.
- Actor identity is UUID-only; usernames appear only in WebFinger.
- Federation is per-user opt-in; an opted-out user has no reachable actor.
- A remote account can only follow and unfollow. Remote likes, replies and boosts are ignored, so a
  remote actor can never move local ranking.
- The inbox verifies the HTTP signature, then requires the activity's actor to match the signer.
- OAuth `/register`, `/token` and `/revoke` are machine-to-machine; `/authorize` is a browser route
  and keeps the ordinary session boundary. `/token` rejects a `resource` that is not the grant's
  bound resource.

See the [API performance requirements](../platform/api-performance.md) and
[backend API instructions](../../../backend/api/AGENTS.md).
