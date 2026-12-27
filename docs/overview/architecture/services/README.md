# Services

Orientation for `backend/services/`. Each package carries its own contract in code, tests and
[`backend/services/AGENTS.md`](../../../../backend/services/AGENTS.md); this page says where things
live and why the layering exists. Read the package, not a copy of it.

## Boundaries

```mermaid
flowchart LR
  API[api routes and MCP tools] --> S[services]
  W[queue workers] --> S
  Q[queue producers] --> S
  S --> DS[data-stores: PostgreSQL, Valkey]
  S --> P[provider modules: Stripe, SES, model providers]
  S -.->|register / getRegistered| R[service-registrations]
```

- A **service** owns one domain's business rules, its SQL and its external integrations. Routes,
  MCP tools and workers are thin callers, so a rule exists once and REST and MCP cannot diverge.
- A service never reaches into another domain's tables. When a domain is unrelated, it is a new
  service.
- **Queues** (`backend/queues/`) only enqueue; **workers** (`backend/workers/`) only unwrap a job and
  call a service. See the [queues map](../queues/README.md).
- **Data stores** (`backend/data-stores/`) own connection and schema access; services import them,
  never the reverse.

## Decisions worth knowing

The primary session registry also acts as the credential-mint receipt for durable OAuth completion.
A completion interrupted before its first mint can initialize authority only when its SID has no
registry row. Existing rows, including revoked or expired sessions, prevent lost authority from
being recreated. Session rows must therefore remain until user deletion; active-SID pruning would
break this invariant. A registry read failure cannot authorize initialization.

Identity verification keeps a keyed document fingerprint after revocation and account deletion so
the same document cannot verify another account. The domain HMAC key must remain stable while these
hashes are retained: changing it would make older hashes uncheckable because raw document values
are discarded. Fingerprint-key rotation is not implemented.

Posts owns embedding-trigger bookkeeping alongside deletion so a terminal skip cannot hide a newly
eligible first community post. Community services retain ban-evasion detection policy; the deleted
author tombstone is not a moderation subject. Keeping this boundary avoids a cyclic dependency
between post mutation and community moderation.

Ban-evasion history scans page eligible banned authors and their posts in UUID order. Each worker
run uses the current `ban_embedding_history_row_budget` and enqueues the next cursor with the
strongest cosine match and first exact content hash match found so far. The existing lookback
applies to bans. Post history runs through the scan's initial upper UUID bound, and a triggering
post restricts only the candidate side of the comparison. The worker scores completed scans and
rechecks winning pairs against current state before using them. Each continuation uses a stable
job ID derived from the initiating job and page so retrying an enqueue cannot create duplicate
pages.

- **Authorization lives in `authorization.mts` as `currentUserCan*`.** One file per service means
  the REST route, the MCP tool and the worker ask the same question. SQL visibility filters belong
  there too.
- **Dependency-inversion registries.** A service that needs a handler owned by another service
  exposes `register*()`/`getRegistered*()` instead of importing it, so the workspace dependency
  graph stays acyclic. Because a missing registration is a runtime failure, every process
  entrypoint imports `backend/service-registrations` once; [the rules policy](../../../../.no-mistakes/rules/policies/required-entrypoint-reachability.yml) enforces both halves.
- **Dedupe expensive work by content hash.** Moderation and embeddings reuse a result for
  byte-identical input rather than paying the provider twice.
- **Human approval gates AI drafts.** Dispute and appeal responses are drafted by an agent but are
  never delivered until a human approves; final resolution waits for delivery. This is a legal
  invariant of the moderation workflow, not a convenience, and the services enforce it in SQL.
- **Retained identities.** Audit and money rows (memberships, refunds, moderation history) point at
  `retained_user_identities`, so they survive account deletion without authorizing the deleted
  user. See the [relational storage rules](../../../../backend/data-stores/psql/AGENTS.md#relational-storage).
- **Classifier runs share one receipt table.** Every fixed classifier uses one lifecycle (receipt,
  lease, attempt cap, completion, sweep) so a new classifier is an adapter plus a row, not a table.
  See the [AI platform](../ai-platform.md).
- **Account linking differs by protocol.** Google and Apple link in one request because the browser
  already holds an ID token. AT Protocol OAuth is a server-side redirect, so linking is two
  functions and a stored authorization row whose callback re-checks the signed-in user; the
  authorization URL is portable, so possession of it must never decide who gets linked.
- **Hash uploads after upload.** The client cannot be trusted to report a hash, and the server has
  to read the bytes to validate format anyway.
- **Referral card catalogs are curated seeds, not scraped,** because the provider's page cannot be
  enumerated reliably by a headless browser.
- **Bloom filters can be rebuilt and lost.** A rebuild's build key expires on its own, so a crashed
  rebuild cannot sit on a no-eviction Valkey forever. A rebuild that outlives that expiry (one day)
  fails rather than publishing a partial filter. Two rebuilds of one filter must not overlap, because
  they share the build key: the queue's ordering key per filter serializes them.
- **A rebuild marks a filter ready only if no add failed while it ran.** The blocklist filters
  compare a generation, which also records when the blocklist last changed. The other filters store a
  token before reading their source, and a failed add unlinks it with the ready marker: `UNLINK`
  still works when Valkey is out of memory, which is when adds fail. They read their source from the
  primary. An add that cannot reach Valkey at all leaves no record there, so the process that
  saw the failure keeps retrying to make the filter unready and then asks for the rebuild. It holds
  one retry per ready key. Two gaps are accepted rather than paying for a durable record: after
  Valkey recovers the filter stays ready without the key until the next retry, and a process that
  restarts loses its retries, apart from one last attempt on graceful shutdown.

## Related

- [AGENTS.md](../../../../backend/services/AGENTS.md)
- [Queues map](../queues/README.md), [AI platform](../ai-platform.md) and
  [monetary values](../monetary-values.md)
- [MCP tools](../mcp/README.md) and [API conventions](../../../../backend/api/AGENTS.md)
- Requirements behind the services: [trust system](../../../requirements/trust-safety/trust-system.md)
