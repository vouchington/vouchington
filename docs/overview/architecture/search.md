# Search Architecture

Post search is powered by a hybrid approach combining full-text search and semantic (vector) search.

```mermaid
flowchart TD
    Req["GET /api/v1/posts"] --> Auth{"Authenticated?"}
    Auth -- yes --> Direct["getPostIds(currentUser, options)"]
    Auth -- no --> TextOnly["toSignedOutSearchQuery(): semantic words become a text query"]
    TextOnly --> Cached["getPostIdsCached(options) — Valkey post_ids_anon cache"]
    Direct --> Sort["detectSearchSort(options)"]
    Cached --> Sort
    Sort --> SemCheck{"semantic_search_query present?"}
    SemCheck -- yes --> Embed["getCachedSearchEmbedding()"]
    SemCheck -- no --> Ctes
    Embed --> Ctes["buildPostSearchCtes(): canonical URL chain, text tsquery, embedding, mute/block exclusions"]
    Ctes --> Select["SELECT + score expressions, JOINs"]
    Select --> Where["WHERE: base/topic/search filters + cursor pagination"]
    Where --> Order["ORDER BY per sort mode"]
    Order --> Limit["LIMIT requested+1"]
    Limit --> PageInfo["Slice to limit, detect has_next_page, encode cursor"]
```

## Matching and ranking

Post search combines audience, post-type, topic and text or semantic conditions on the shared
discovery query. Topic terms are conjunctive; alternate attachment sources satisfy each topic.
When keyword and semantic signals are both present, they contribute to the same relevance rank.

Semantic search needs a signed-in user, for topics, posts and news items alike. A signed-out request
searches the same words as text
([`toSignedOutSearchQuery`](../../../backend/services/search-params/signed-out-search-query.mts)), so
its results stay cacheable and never cost an embedding call.

## Time bound

Post search is always bounded by time, so a request reads a recent window of the newest-first id index rather than the whole table, and callers opt into longer history explicitly. The personal Feed is a separate default. Exact lookups and counts (RSS XML, pickers, facets, URL-id lookups) must not lose rows, so they opt out of the default instead of inheriting it. A drafts listing keeps the full history only when the author is viewing their own posts; the drafts flag does not widen any other search, including anonymous and cached ones.

## URL Search Min-Length

The URL search endpoint (`GET /api/v1/urls?query=`) requires a minimum query length after trimming (`backend/services/urls/search.mts`). Shorter queries return a 400 error. The trimmed query is matched as a literal substring: `%`, `_`, and `\` are escaped before the `ILIKE`, so wildcard-only input such as `%%%` cannot bypass the minimum length or match every URL.

## Hashtag Filter Dimensions

Post-search hashtag terms are ANDed together. Linked hashtags become topic terms, so aliases
rolling up to a selected topic do not impose a second exact-hashtag restriction. Standalone
hashtags retain their exact membership filter. Input validation rejects excess hashtag terms
before resolving them; REST (including the top-bar `GET /api/v1/search`), the website and MCP share this resolution and rejection behavior.
Topic search applies those terms on the sort-key walk and stops at the page limit.
Topic text search also matches words against the normalized slug, so accents can differ when the
topic's slug follows its name.
