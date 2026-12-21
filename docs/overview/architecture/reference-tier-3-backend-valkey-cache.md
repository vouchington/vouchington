# Tier 3: Backend Valkey Cache

[Back to Caching Strategy reference](reference-caching-strategy-cache-tiers.md#tier-3-backend-valkey-cache)

#### Entity Cache

Single-entity lookups cached in Valkey with stale-while-revalidate. Config: `backend/services/entity-cache/config.mts`.

Entity cache uses batch fetching (`get*CachedBatch`) and asynchronous re-fetching when TTLs are about to expire.

Markdown renderers share `markdown_admin` by author UUID across viewers. A batch read from the
PostgreSQL primary fills both positive and negative results. Role grants and account deletion evict
the author's entry after commit. This flag controls author markup and never authorizes a viewer.

Content provenance uses two batches. `post_provenance`, `topic_provenance`, `community_provenance`
and `rss_feed_provenance` hold the creation channel and internal OAuth client ID by entity UUID.
Entity invalidation evicts these entries alongside the corresponding entity. `provenance_clients`
holds the public identifier, name, metadata URL and verification timestamp by internal client ID.
Renames, verification changes and metadata refreshes evict the client independently of its content.
Both batches fill from the primary. Transaction and explicit primary reads bypass both caches.
Responses apply staff and anonymous-author visibility after lookup, so viewers share only raw facts.

Hacker News cards resolve source URL IDs through `hacker_news_roots` and share counts and
lookup timestamps in `hacker_news_state` by canonical URL ID. Details and multi-URL cards
also read `hacker_news_items`. Each item entry holds the bounded stored rows. Readers apply
current display limits. Refresh, alias cleanup and retention evict state and items after commit,
including zero-hit lookups. Canonical rewrites evict changed pointers. When a rewrite flattens
incoming aliases, a new root generation makes old pointers unreachable without enumerating them.
Transaction and explicit primary reads bypass these caches.

Election summaries use the same cached batch contract. Client-facing API responses return election
data as sidecars (`post_elections`, `topic_elections`, `hostname_elections`,
`rss_feed_item_elections`, or singular detail sidecars) fetched through `get*ElectionByIdCachedBatch`.
The entity VIEW payload itself must not include nested `election` objects or raw vote aggregates.

Post lists share `experience_series_membership` by experience post id. One primary query fills
all misses with whether the post belongs to a series. A first follow-up evicts its anchor after
commit. Deletion evicts the deleted post, and post publication evicts the captured keys. Series
members still need the live viewer-specific visibility filter before the five-row preview limit.
The shared entry contains no titles, slugs or viewer permissions.

Topic metrics cache only stores public-safe values. For topics this includes public tab counts
(`discussions`, `reviews`, `experiences`, `news`, `latest`) plus ratings/bookmark aggregates. Each
tab count is exact up to the profile count cap and `count_capped` records when the number stopped
there. Any
viewer-aware tab counts used for `N+` / `0+` UI are computed at request time for authenticated
topic detail responses and are not written into the shared entity cache.

User profile metrics have two cached audiences, and every other viewer computes live:

| Entry                | Key                 | Who reads it                         | Why others cannot share it                                                        |
| -------------------- | ------------------- | ------------------------------------ | --------------------------------------------------------------------------------- |
| `user_metrics`       | user id or username | Anonymous viewers                    | —                                                                                 |
| `user_metrics_owner` | user id             | The owner, when not an administrator | Owner-only counts: private and unapproved posts, anonymous posts, `private_count` |

Signed-in non-owners stay live because their counts depend on the viewer: a `users` or
followers-only post counts only for some viewers, a comment on a followers-only root counts only for
followers of the root's author, and a users-roster community counts only for signed-in viewers.
Administrators stay live because they see counts the owner does not.

The owner entry is filled only by the owner's own read, from the primary, and holds no
recently-viewed counts: those change on every page view and are read from Valkey on each request.
It is evicted after commit on the owner's post writes (the `identity_author` publication key,
which also covers every suspension path), on every user relation write for each user side of the
row (follows, saves, hides, mutes, blocks), on topic-merge moves of a user's topic bookmarks, on
the account-deletion purge of a deleted user's relations (for each user on the object side), by
`invalidate.user_metrics` (community membership), by `invalidate.usersWithMetrics` (account
deletion), and by the debounced metrics refresh job. Every eviction leaves valkyries' 60-second
invalidation marker, so the owner's reads in the minute after a write compute live and are not
stored. A change to someone else's root that the owner commented on (deleted, archived,
unapproved, made followers-only, or its author suspended) reaches the owner's comment count only
when the one-hour TTL ends. Likewise, when someone else deletes a post, topic or user the owner saved,
hid, followed, subscribed to, blocked or muted, the owner's `private_count` drops it only when the
TTL ends: evicting every holder of a relation to a deleted target would be an unbounded fan-out.

#### Search/List Cache

Cached wrappers for list/search queries, used for logged-out users only. Config: `backend/services/entity-cache/search-cache.mts`.

Anonymous RSS, web search, and hashtag resolution reuse backend caches across edge misses.
RSS description caching includes the author-role lookup used to render trusted HTML.
Cached publication state is served without a request-time database recheck, including when
filtering Hacker News references. The Worker owns edge TTL policy; Cache-Tag purging is
reserved for legal copyright and user deletion, never freshness.

RSS post snapshots bind public eligibility and response content in one database read on cache
miss. They are isolated from the mutable entity cache: retained search IDs cannot hydrate a
private edit, while a warm RSS snapshot can continue serving its previously public content.
Legal removal advances the RSS snapshot namespace before edge purging. The generation is
read from Valkey's primary and is never advanced for an ordinary edit or a completed restore.
Copyright withholds and restore denials share one legal-removal hook. It runs only after the
public projection change has committed and before the intent outcome commits, so that commit
is the eviction receipt and a failure leaves the intent owed. User deletion runs the same
surfaces from its durable legal-removal work row, which recovery retries until it succeeds.
Retired snapshots expire naturally without a key scan.

#### Recently viewed

The viewed collections under `/api/v1/users/me/` use the verified anonymous session or
the signed-in account. Clients cannot select another session. The Worker bypasses shared
caching and the API sends private, no-store responses. Counts come directly from the
owner's sorted sets and stay exact. Global Privacy Control blocks these reads, page-view
updates and the transfer at sign-in.

Successful sign-in consumes the anonymous sets once. Valkey keeps the latest score per
entity and the newest 1,000 entries per kind for 30 days. The first transfer claims the
session so an in-flight anonymous write cannot repopulate it for another account.
If Valkey remains unavailable, the API reports the failure and preserves the completed
sign-in. There is no durable copy of the history outside Valkey for request serving.
