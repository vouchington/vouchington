# Public Post Eligibility

[Back to Post / Comment Creation Pipeline](post-lifecycle.md)

Public eligibility is persisted state, separate from an individual viewer's authorization. The
canonical SQL owner is
[`buildPublicPostEligibilityFilter`](../../../backend/modules/feed-query-builders/post-publication-eligibility.mts).
SQL readers join a candidate post to `COALESCE(candidate.root_post_id, candidate.id)` and
compose the canonical predicate for their access mode; callers must not restate a partial
publication check. Anonymous requests
consume cached public responses without checking each candidate against current publication state
at request time. The Cloudflare Worker owns edge cache freshness TTLs; anonymous origin snapshots
expire through their own cache TTL. Cache tags and server/CDN purges are reserved for legal,
copyright, and user-deletion events. Those events advance an origin cache namespace before edge
purge, so later origin cache lookups cannot reuse pre-removal snapshots.

After a producer commits a public-state change, it queues the previous identity keys and affected
entities captured inside the transaction. The worker reads current identities in bounded pages and
applies sitemap, rating, metrics, and notification effects to both sets. It still evicts affected
origin entity caches, while anonymous response snapshots age out through TTL. Repeated jobs are
safe because these effects recompute current state. A process failure between commit and enqueue can
leave a cache entry stale until its TTL, a
sitemap entry until its next rebuild, or a notification until its next reconciliation. The capture
and application boundary is owned by `backend/services/post-publication` and
`backend/workers/post-publication`.

Author and community eligibility also affects inherited visibility in comment threads. Scope
discovery therefore follows affected posts downward to their descendants, while captured previous
identities remain applicable even when their live relations have disappeared. A logical change
starts scope discovery once even when its previous identities require multiple payloads.

## Eligibility matrix

| Dimension                     | Public discovery requirement                                                                                                                                                                                                                                                                                                    | Direct/viewer rule                                                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Type and provenance           | User-created discussion, link, review, experience, and comment use the shared lifecycle. `article` and `blog_post` are trusted only when created by an administrator. `story` is system-created through the story service and requires a discoverable source. `topic_recommendation` is excluded from ordinary public listings. | Viewer access follows the same candidate/root provenance and type gates; staff workflow routes remain explicitly scoped.   |
| Clearance state               | Candidate and root must be approved. Pending, in-review, rejected, and held rows are excluded.                                                                                                                                                                                                                                  | Creator and staff exceptions are viewer-specific; a pending candidate cannot inherit an approved root.                     |
| Audience                      | Root must be public to everyone.                                                                                                                                                                                                                                                                                                | Root broadcast/privacy may grant the creator, signed-in users, followers, mutual followers, members, or staff access.      |
| Root or source                | A comment must have an eligible root. A story post must retain an eligible discoverable RSS source.                                                                                                                                                                                                                             | The requested candidate is checked together with its root/source.                                                          |
| Community                     | Scoped content needs an active approved community review and a public, non-deleted community.                                                                                                                                                                                                                                   | Active members and staff can receive viewer-specific access; public community publication is still required for discovery. |
| Archive, deletion, suspension | Candidate/root archive, deletion, or active author suspension excludes discovery.                                                                                                                                                                                                                                               | Deletion always denies. Archive and suspension are discovery exclusions, not blanket direct-link denials.                  |

## Provenance boundary

Post type alone never grants trusted publication. Administrative article/blog creation and the
`@story-teller` story pipeline are controlled creation paths; other rows, including historical rows
with those types but no trusted creation provenance, use ordinary shared eligibility. This keeps
future authoring paths from becoming implicitly trusted by a type check.

## Reader inventory

[`static-code-analysis/post-publication-reader-inventory.json`](../../../static-code-analysis/post-publication-reader-inventory.json)
classifies every reader found in the registered public-reader scopes in
[`post-publication-reader-inventory-source.mts`](../../../static-code-analysis/repo-file-policy/post-publication-reader-inventory-source.mts).
Adding a public service namespace therefore also requires registering its scope.
A fragment that only names `posts` columns counts as a reader. SQL whose table name is built at run time
is not found, so classify such a reader by hand.

For a `public-view` reader, the inventory checks that each live `posts` or
`view_posts` alias matches `view_public_post_eligibility.post_id` on its own
`id`. A join on `true` cannot prove that the returned post is public.
The inventory checks both source templates and SQL recovered at execution
sites. An unresolved appended fragment fails the check. The landing-page
lookup has two variants at the same call. The check allows one unfiltered
`posts` alias across both variants. It cannot verify which branch is the
owner lookup. When changing this reader, verify that the public branch
always applies the eligibility filter.
Use an inner join or a mandatory equality in the same query. The landing-page
reader also uses a correlated `EXISTS`. Only its complete `SELECT 1` predicate
is accepted, ignoring indentation, because an aggregate can produce a row for
empty input. [Upstream tracking](https://github.com/jongleberry/no-mistakes/issues/10347)
covers the general rule.
