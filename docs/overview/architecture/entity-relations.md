# Entity Relations

A config-driven system for managing many-to-many and one-to-many relationships between entities as a directed weighted graph. Each relation type gets its own PostgreSQL table, generated automatically from configuration.

## Semantics

Relations follow a sentence structure: `[Subject] [Predicate] [Object]`. The subject is the primary entity (optimized for querying), and the predicate describes the relationship.

User moderation tags reuse the election-backed `category` predicate as
`User → category → Topic`. The allowed topic objects are a closed catalog (`Bot`, `Spammer`), and
the generic entity-relations API admits only this exact user-subject tuple. Personal user-subject
relations such as follow, mute, and block remain bookmark API concerns.

## Story source replacement

Story projection admits one prefix of the story's active RSS items, ordered by item id up to the
post related-URL cap and the generation's high-water mark, then soft-deletes projected rows whose
URL is outside that eligible prefix. The row stays because votes and history reference it. The
provider screen finishes before the admission transaction opens. Admission and the prune then run in the
same transaction as the prefix hostname locks. Those locks are a fixed stripe set shared with
hostname blocking, so a full prefix cannot exhaust the lock table.
Rows inside the prefix that are blocked or are referral links are not admitted, and projected
copies of those URLs come off. Eligible items past the prefix stay off the post until a later
generation; the statement does not walk further to refill the cap. A lowered cap takes effect on
the next refresh: projected URLs outside the new prefix come off. Changing the cap does not by
itself start a generation.

Relations a person added by hand are left in place. A projected row that a person later touches is
kept by the generation's mutation fence. Refresh copies that fence onto the new generation, and
cleanup removes only older generations, so the edit stays protected. A block that lands on an
already-written URL after this statement commits is handled by the next generation, which prunes
projected URLs missing from the new eligible prefix.

Post-related URL writes check the relation cap before writing, so sequential requests refuse new
relations above capacity. Concurrent admissions may exceed the cap; it is a best-effort guard for
this relation type, as for the others.

## Table Structure

- User-subject relation tables (`relation__user__*`) are **not partitioned** and use plain B-tree indexes, because HASH partitioning caused reverse-lookup fan-out — see [partitioning-strategy.md](partitioning-strategy.md)
- No destructive actions on config removal -- unused tables persist but are no longer referenced

## Side Effects

`upsertEntityRelation` has the following side effects beyond writing the relation row:

- **Election vote stats** — standalone election-backed writes cast the upvote in-process, then enqueue the elections vote-stats worker. A caller-supplied transaction writes the vote and refreshes `votes_score_net` on that same transaction; the owning transaction wrapper invalidates changed election-cache entries after commit, so no worker observes uncommitted rows. A process failure in that post-commit gap leaves at most the normal five-minute election-cache TTL. Production callers that filter on `votes_score_net > 0` (public topic metrics, viewer-aware topic counts, feed eligibility, search) can rely on committed transactional writes; asynchronous standalone writes still wait for the worker. Tests that only need eligible fixture state use `relatePostToTopic` from `@voucha/test-helpers`, which inserts the final scored relation directly without service or worker side effects.
