# Tier 3: Backend Valkey Cache

[Back to Caching Strategy reference](reference-caching-strategy-cache-tiers.md#tier-3-backend-valkey-cache)

The entries, their TTLs and what evicts them are code: start at `CACHE_TTLS_SECONDS` in
`backend/services/entity-cache/config.mts` and follow an entry's name. This page records the rules
that decide what an entry may hold, where it fills from and which staleness is accepted.

## Admin cache clearing

Declare a clearable namespace in `backend/data-stores/valkey/cache-definitions.mts` with
its admin group and base prefix. Spread that definition into the cache constructor.
Use `suffix` for a version or provider so clearing the base removes all variants.
Both admin clear and service flush derive their targets from these definitions, including
services the process never loads. Keep the catalog free of service and client imports.

The eight groups cover 56 base prefixes. The six additions are `community-memberships-by-user`,
`community-moderators`, `podcast_chapters`, `prioritized_referral_links`, `landing_page_analytics`
and `fediverse-search`.

For a cache with its own invalidation lifecycle, pass a prefix and explain the exclusion
in `adminClearExclusion`. A general clear must leave worker-refreshed payment trust intact.

**User decision** — Exclude search embeddings from all admin clears and service flushes.
The prefix identifies the embedding table, and the vector for a normalized query stays
the same within that table. Clearing Valkey adds lookup work without improving freshness.
PostgreSQL can refill Valkey, but a miss in both caches costs another Vertex call.

## Entity cache

### Filling

Concurrent single-key misses for one key share one load per process and receive the same object, so
callers never change a cached result. The load runs in the first caller's context: a cache that any
caller needs read from the primary fills from the primary for every caller. Batch reads do not share
loads.

Entries that writes evict fill and refresh from the PostgreSQL primary. A replica that trails the
evicting commit would put the old row back until the TTL ends, so an edit or a removal would seem
undone. Two kinds of entry fill from the replica instead. Ranked referral links
[accept that lag](../../requirements/users/REFERRAL-LINKS.md).
[Search and list entries](#searchlist-cache) choose per entry.

Writes evict after commit. Transaction and explicit primary reads bypass the cache.

### What a shared entry may hold

Viewers share entries, so an entry holds only facts that are the same for all of them. Anything that
depends on the viewer, or that must take effect at once, is applied after the lookup:

- **Visibility and permissions.** Content provenance, topic attributes, curated aside items and
  experience series membership are cached without them; each read resolves the entity or the viewer
  first. `markdown_admin` controls author markup and never authorizes a viewer.
- **List rows are not cached.** They hold visibility, so their eviction would have to succeed, and
  list edits, removals and account erasure would fail when Valkey is down.
- **Profile link images.** Placements follow the media-delivery registry and legal withholding, so a
  cached link with an image reads its placement live.
- **Server blocks.** `fediverse_instances` holds only public NodeInfo columns. The inbound
  ActivityPub block check reads PostgreSQL, never this entry.
- **Elections.** Responses return them as sidecars. The entity VIEW payload must not include nested
  `election` objects or raw vote aggregates.
- **Topic tab counts.** Viewer-aware counts are computed at request time and never written to the
  shared entry.

### User metrics

Everyone shares one entry per user, with public activity counts and collection totals that are masked
after lookup. A non-administrator owner reads private totals from a separate entry that only the
owner's own read fills; administrators load them live.

### Accepted staleness

- When someone else deletes a post, topic or user the owner saved, hid, followed, subscribed to,
  blocked or muted, the owner's `private_count` drops it only when the TTL ends: evicting every
  holder of a relation to a deleted target would be an unbounded fan-out.
- Seeds and migrations write without evicting. Publisher type parent edges, countries, currencies,
  and the referral rule sets, rules and program links from the config-driven seed appear when their
  entries expire.

## Search/List Cache

Cached wrappers for list and search queries, used for logged-out users only
(`backend/services/entity-cache/search-cache.mts`). Signed-in requests never read or fill them, so an
editor always reads live results.

Feed, community, hostname, hostname URL and web search entries hold result ids and the values that
belong to the search. Their rows are read by id from the entity caches, which writes evict, so a saved
edit shows to logged-out readers too. Which rows a search returns, and their order, can trail a write
until the entry expires. A community made private drops out on the next read.

A legal removal or account deletion retires every search and list entry, and a lagging replica
could refill one with what was removed. Entries that serve stored content therefore fill from the
primary. Entries of IDs and counts fill from the replica, and the reads that turn those IDs into
content use the primary. RSS post descriptions render only the Markdown in their key.

Three entries serve content and still fill from the replica: `web_search_anon` (page snippets),
`web_search_details_anon` (page titles and vouch counts) and `topic_ids_anon` (topic ids, names and
slugs). That window is accepted because full-text and
semantic search are the costly queries. An entry filled from a trailing replica keeps the old value
for `SEARCH_CACHE_TTL_SECONDS`, and an edge response built from it then lasts for the Worker's
anonymous or bot TTL. Omnisearch takes only ids and their order from `topic_ids_anon` and reads
names and slugs from the topic entity cache. The `results` of `GET /api/v1/topics` and
`GET /api/v1/fediverse/instances` still carry the stored ones.

Signed-out news sidecars (`news_stories_anon`, `news_previews_anon`, `news_embeds_anon` and
`news_hn_anon`) and topic relation previews (`topic_relation_previews_anon`) keep their content
for up to 60 seconds. We accept that delay after edits because these supplemental previews do
not determine which results qualify. Serving them together avoids rebuilding each preview on
every request. Signed-in readers bypass these entries.

Cached publication state is served without a request-time database recheck, including when
filtering Hacker News references. The Worker owns edge TTL policy; Cache-Tag purging is
reserved for legal copyright and user deletion, never freshness.

RSS post snapshots bind public eligibility and response content in one database read on cache
miss. They are isolated from the mutable entity cache: retained search IDs cannot hydrate a
private edit, while a warm RSS snapshot can continue serving its previously public content.
Legal removal advances the RSS snapshot namespace before edge purging. The generation is
read from Valkey's primary and is never advanced for an ordinary edit or a completed restore.
Retired snapshots expire naturally without a key scan. How an owed purge is retried is in
[Legal cache removal](queues/README.md#legal-cache-removal).

## Recently viewed

The viewed collections under `/api/v1/users/me/` use the verified anonymous session or
the signed-in account. Clients cannot select another session. The Worker bypasses shared
caching and the API sends private, no-store responses. Global Privacy Control blocks these reads,
page-view updates and the transfer at sign-in.

Successful sign-in consumes the anonymous sets once. The first transfer claims the
session so an in-flight anonymous write cannot repopulate it for another account.
If Valkey remains unavailable, the API reports the failure and preserves the completed
sign-in. There is no durable copy of the history outside Valkey for request serving.
