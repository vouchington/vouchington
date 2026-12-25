# Tier 3: Backend Valkey Cache

[Back to Caching Strategy reference](reference-caching-strategy-cache-tiers.md#tier-3-backend-valkey-cache)

#### Entity Cache

Single-entity lookups cached in Valkey with stale-while-revalidate. Config: `backend/services/entity-cache/config.mts`.

Entity cache uses batch fetching (`get*CachedBatch`) and asynchronous re-fetching when TTLs are about to expire.

Concurrent single-key misses for one key share one load per process and receive the same object, so
callers never change a cached result. The load runs in the first caller's context: a cache that any
caller needs read from the primary fills from the primary for every caller. Batch reads do not share
loads.

Entries that writes evict fill and refresh from the PostgreSQL primary. A replica that trails the
evicting commit would put the old row back until the TTL ends, so an edit or a removal would seem
undone. Two kinds of entry fill from the replica instead. Ranked referral links
[accept that lag](../../requirements/users/REFERRAL-LINKS.md).
[Search and list entries](#searchlist-cache) choose per entry.

Markdown renderers share `markdown_admin` by author UUID across viewers. A batch read from the
PostgreSQL primary fills both positive and negative results. Role grants and account deletion evict
the author's entry after commit. This flag controls author markup and never authorizes a viewer.

The community page shares `community_metrics` by community UUID across viewers. A primary query
fills each miss from `view_community_metrics`. Every membership mutation, list add or removal,
proxy follow or mute, and account-deletion purge of those rows evicts the entry after commit.
`post_count` follows public post eligibility, so post publication drives it: communities named when
a change is captured are evicted at commit, and the effects job evicts those it learns only from
live posts, such as the communities of a suspended or deleted author, when it runs.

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

Post cards and detail pages share `post_hacker_news_urls` by post UUID across viewers: the URL IDs
a post asks Hacker News about, filled from the primary. A related URL relation that enters, leaves
or moves in a post's positive ranking evicts the entry after commit, and so does every post write.
Transaction and explicit primary reads bypass it.

The post detail author bio comes from `users_public`. A bio edit, a language detection write and
account deletion evict it after commit. The same request loads a recommendation's reviewer in the
same batch.

Topic pages share two entries by topic UUID across viewers, both filled from the primary:

- `topic_hierarchy` holds a topic's live parent and child IDs and totals, which first pages read; a
  page after a cursor reads PostgreSQL. A parent edge written or removed evicts both ends after
  commit, and so does each edge a topic merge moves. Hiding or reviving a topic evicts every topic
  that shares an edge with it.
- `topic_content_updates` holds who last edited the topic's content and when. A topic revision
  evicts it after commit. The editor comes from `users_public`, which changes to that user evict.

The publisher type seed migrations write parent edges without evicting; those entries expire by TTL.

The topic page decides `experiences_indexable` from the public experience count in `topic_metrics`,
so it has no entry of its own. Cache misses and the `topic_metrics` refresh job both read the
primary. It reads the posts only when the count stopped at a profile count cap below the indexing
minimum. The publication effects job evicts `topic_metrics` after a post stops or starts being
public.

`GET /api/v1/curated-aside-items` shares `curated_aside_items` by aside type across viewers. A
primary query fills each miss with that type's curated rows and whether each row's feed is deleted
(`is_source_deleted`). Names, visibility and the other deletions are not in the entry: each read
takes them from the topic, community and feed entity caches. Creating, removing and reordering an
item, a topic merge that moves one, deleting its feed and purging its curator evict the entry after
commit.

`countries` holds the country list and `currencies` holds the currency table, which every page of
`GET /api/v1/currencies` is cut from. Only migrations write those tables, so the entries expire by
TTL.

The topic attribute routes and `referral-program/validation-info` share `topic_attributes` by topic
UUID across viewers: the topic's card, retailer, retailer country, rewards program, status and
spending category rows, and a referral program's validation info. A primary query fills each miss.
Attribute upserts, the spending category replacement, the row a topic type change creates, topic
merges, linking and unlinking a rule set, and writes to a linked rule set or its rules evict it after
commit. Topic visibility is not in the entry: each route resolves the topic first.

Public referral link validation reads share two entries, both filled from the primary.
`referral_link_validations` holds a rule set and its leading rules by rule set UUID, and
`referral_link_validation_list` holds the leading rule sets by slug; `CACHED_REFERRAL_VALIDATION_ROWS`
in `backend/services/referral-program-link-validations/cached.mts` bounds both. A rules page reaching
past that bound, a lookup by slug, a list search and a page after a cursor read PostgreSQL. Rule set
and rule writes evict the two entries after commit. The config-driven seed writes rule sets, rules and
program links without evicting, so these entries and `topic_attributes` pick them up by TTL.

`copyright_jurisdiction_availability` holds which territories have an active policy approval.
Recording and withdrawing an approval evict it after commit.

`GET /api/v1/fediverse/instances` and `/instances/:id` share `fediverse_instances` by topic UUID
across viewers. It holds only the public NodeInfo columns, filled from the primary, so blocking
a server changes nothing in it. Classification and topic merges evict it after commit. The inbound
ActivityPub block check reads PostgreSQL, never this entry.

`list_provenance` holds a list's creation channel and OAuth client id by list UUID. No statement
updates them, so the entry only expires, and a route reads it after it has checked that the viewer
may see the list. The list row itself is not cached: it holds visibility, so its eviction would have
to succeed, and list edits, removals and account erasure would fail when Valkey is down.

Profile and post detail pages share `profile_links` by user UUID across viewers. A primary query
fills each miss with the user's links and their URLs. Creating, editing, deleting and reordering a
link, and purging the account, evict the entry after commit. Image placements stay out of the entry
because they follow the media-delivery registry and legal withholding: a cached link with an image
reads its placement live. The owner's editor reads the links live.

`public_bluesky_accounts` holds the Bluesky account a profile shows, by user UUID, or an empty list.
A primary query fills it, and it is evicted together with the user's other entries.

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

All viewers share `user_metrics:v3`, keyed by user ID or username and filled from the primary.
Posts and community memberships count public activity only. Collection totals are masked after lookup using cached
anonymous visibility or live signed-in permissions. The signed-in minimum flag is set on the
response. A non-administrator owner reads private totals from `user_metrics_owner:v2` by ID in
parallel. Administrators load authorized private totals live.

The owner entry is filled only by the owner's own read, from the primary.
Recently viewed totals are replaced on each request with a fresh read from Valkey.
Relation writes evict the owner entry for each user side after commit. Only user, topic
and RSS feed follows and unfollows also evict the shared entry by ID. A user follow affects
both profiles. The same rule applies to bulk unfollows, topic merge conflicts and relation
purges during account deletion. Saves, hides, mutes and blocks leave shared entries intact.

Post writes (including suspension through the `identity_author` publication key), membership
changes and account deletion evict both entries. The debounced metrics job refreshes shared
counts and evicts private totals. Each eviction leaves a 60-second marker during which the
affected entry is computed live without storing the result. When a root post becomes followers-only
or is deleted, the publication worker walks replies in pages, including nested replies. Each page
evicts both entries for its authors, so the next profile read recomputes the shared comment count.

When someone else deletes a post, topic or user the owner saved,
hid, followed, subscribed to, blocked or muted, the owner's `private_count` drops it only when the
TTL ends: evicting every holder of a relation to a deleted target would be an unbounded fan-out.

#### Search/List Cache

Cached wrappers for list/search queries, used for logged-out users only. Config: `backend/services/entity-cache/search-cache.mts`.
Signed-in requests never read or fill them, so an editor always reads live results.

Feed, community, hostname, hostname URL and web search entries hold result ids and the values that
belong to the search (cursor score, snippet, community counts). Their rows are read by id from the entity caches in
one batch, which writes evict, so a saved edit shows to logged-out readers too. Which rows a search
returns, and their order, can trail a write until the entry expires. A community made private drops
out on the next read.

A legal removal or account deletion retires every search and list entry, and a lagging replica
could refill one with what was removed. Topic relation previews, news stories and embeds, hostname
top URLs and RSS post snapshots serve stored content, so they fill from the primary. Entries of IDs
and counts fill from the replica, and the reads that turn those IDs into content use the primary.
RSS post descriptions render only the Markdown in their key.

Two entries serve content and still fill from the replica: `web_search_anon` (page snippets) and
`topic_ids_anon` (topic ids, names and slugs). The owner accepted that window because full-text and
semantic search are the costly queries. An entry filled from a trailing replica keeps the old value
for `SEARCH_CACHE_TTL_SECONDS`, and an edge response built from it then lasts for the Worker's
anonymous or bot TTL. Omnisearch takes only ids and their order from `topic_ids_anon` and reads
names and slugs from the topic entity cache. The `results` of `GET /api/v1/topics` and
`GET /api/v1/fediverse/instances` still carry the stored ones.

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
Copyright actions owe their purge as a durable work row, written in the same transaction as a
withhold's terminal outcome, a restore's completion or a restore denial. The first attempt follows
that commit, and reconciliation retries it with growing delays until it succeeds, so a purge outage
delays eviction without failing the action. User deletion runs the same legal-removal surfaces from
its own durable work row.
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
