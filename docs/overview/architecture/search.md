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

## Omnisearch

The server flag `semanticOmnisearch` defaults to off. For signed-in free-text searches it starts
one cached query embedding alongside the word searches. Group requests, pasted URLs, unknown
hashtags and queries with no remaining text skip the lookup. The two content sections wait at most
100 ms from the start of the lookup. A timeout, quota error or failed lookup leaves word results
intact. A late cache fill can benefit a later request.

Word matches keep their order. News keeps one article per story across both searches. Each section with space left appends distinct results from its
existing semantic search in relevance order, keeping hashtag filters and applying viewer exclusions
to semantic posts. Post suggestions use only the first HNSW scan so selective filters can leave
slots empty without extending the scan. Combining both query fields directly would require both matches for posts and
discard the words for news. Post continuation pages keep their original word cursor and never
repeat the semantic suggestions. Other sections and signed-out caches are unchanged.

## Semantic query cache

Search trims the query, collapses whitespace and lowercases it. The SHA-256 hash covers the
Vertex query prefix and normalized text. Documents hash a JSON title/body pair, so identical
words cannot select a document vector. Neither cache stores the query text.

Valkey serves hits for one day. On a miss the embedding Bloom filter can rule out a PostgreSQL
lookup. A hit in `gemini_embedding_2_embeddings` refills Valkey. Otherwise Vertex supplies the
vector and token count for a single insert, followed by Bloom publication and a Valkey fill.
The daily retention sweep removes rows after 90 days without an update. Reads do not extend it.
Search reports cache errors and waits at most 250 ms each for lookup and persistence. A late
operation can finish after the search stops waiting.

## Time bound

Post search is always bounded by time, so a request reads a recent window of the newest-first id index rather than the whole table, and callers opt into longer history explicitly. The personal Feed is a separate default. Exact lookups and counts (RSS XML, pickers, facets, URL-id lookups) must not lose rows, so they opt out of the default instead of inheriting it. A drafts listing keeps the full history only when the author is viewing their own posts; the drafts flag does not widen any other search, including anonymous and cached ones.

## URL Search Min-Length

The URL search endpoint (`GET /api/v1/urls?query=`) requires a minimum query length after trimming (`backend/services/urls/search.mts`). Shorter queries return a 400 error. The trimmed query is matched as a literal substring: `%`, `_`, and `\` are escaped before the `ILIKE`, so wildcard-only input such as `%%%` cannot bypass the minimum length or match every URL.

## Web Search Scopes

Web search reads one of three sets of links:

| Scope       | Links                                       | Default order   | Who sees it |
| ----------- | ------------------------------------------- | --------------- | ----------- |
| `web`       | Crawled pages and known addresses           | Relevance       | Everyone    |
| `community` | Links any member endorsed publicly          | Newest activity | Everyone    |
| `following` | Links endorsed by people the viewer follows | Newest activity | The viewer  |

Most vouched compares distinct people who vouched within the scope window,
then newest activity and URL ID. Each person counts once across addresses of a canonical
page. The displayed total includes all time and all members, even in People I follow.
Counting stops at `vouch_count_cap` eligible vouches, so the total is then a lower bound,
marked by `count_capped` and shown with a plus sign. This bounds the read for a very popular page.

Text in the `community` and `following` scopes matches the address or the crawled text of any
address of a page, and the page is listed once.

Most trusted takes up to `chunk_cap` matching chunks, keeping the best chunk per address.
It also takes up to `chunk_cap` newest matching addresses and up to `chunk_cap` matching
addresses ordered by their page's newest live vouch. Discovery inspects only the newest
`vouch_scan_cap` undeleted vouches across all sites, before checking the
voucher and search filters. An older page outside the newest address and content matches
can be missed if all its vouches fall outside that window. Scoring still counts all live
vouches for a match, regardless of age. A vouch on any address of the
canonical page qualifies. Both address sets exclude content matches. The search removes
duplicate addresses before scoring and applies the cursor only after scoring.
It scores each match as `vouch_weight × distinct page vouchers + site_weight × votes_score_net`.
These settings and their defaults are in [`web-search-config`](../../../backend/services/web-search/config.mts).
Ties use relevance, including content before address matches, then descending URL ID.

Surprise me draws uniformly from up to `random_cap` recent eligible pages.
A previous pick falls behind every alternative before the cap and the draw.
The viewer's own vouches exclude all addresses of that page.

All scopes read the title and up to 500 characters of description together from the latest
successful crawl. The RSS embed extractor prefers embed metadata, then Open Graph, Twitter
and plain description tags. Results show matching text in place of the description when available.
MCP wraps both fields and titles as external text.

An endorsement is a vouch, a post that holds the link, an upvote, a share with followers, or an
entry in a public list. Each result says which of these put it there. Saves, reads, hides, private
sends and clicks are private, so they never count, and an anonymous post never names its author.
Following applies each person's `likes_visibility` and `shares_visibility`. Community names nobody,
its list entries come only from public communities' link lists, and it counts a share only when the
sender's `shares_visibility` is `everyone`. It also ignores a post, and every signal from it,
while the post's net vote score is negative. People I follow has no such filter.

Community reads stored vote totals instead of every vote, so an upvote is dated by the post's creation
or the article's publication. A new upvote does not move an older link up or bring back one from
before the window. People I follow dates each upvote by when it was cast.

Both endorsement scopes read a time window from `web-search-config`, and accept an empty query.
`site:example.com` keeps one site and its subdomains in every scope.

The `search_web` MCP tool has no `following` scope: a credential that can search the web must not
reveal whom its owner follows.

## Hashtag Filter Dimensions

Post-search hashtag terms are ANDed together. Linked hashtags become topic terms, so aliases
rolling up to a selected topic do not impose a second exact-hashtag restriction. Standalone
hashtags retain their exact membership filter. Input validation rejects excess hashtag terms
before resolving them; REST (including the top-bar `GET /api/v1/search`), the website and MCP share this resolution and rejection behavior.
Topic search applies those terms on the sort-key walk and stops at the page limit.

## Name search

Topics, source titles, community names and public lists ignore accents and case. Every
space-separated word must match, in any order. One or two letters must start a word.
Three or more letters can appear anywhere. For example, `ha` finds “North-Harbor”,
`ar` does not, and `arb` does. The same rule applies to `東京` in “東京 Tower”.
Hyphens and other punctuation mark word starts. Typed `%`, `_` and `\` are literal.
The search accepts up to 16 words (`search-params-config.max_name_words`).

PostgreSQL folds both sides with `fn_fold_name`. A leading space gives short prefixes
a word boundary so each expression index can narrow the search with padded trigrams.
Unscoped searches need a letter or digit. A topic slug can differ from its name
(“Vouchington” has the slug “voucha”), so it has its own index and follows the same rule.
Community slugs also have a folded trigram index so filters can find a community by its handle.
Each community term can match the name or a whole word in the description through the
English text index. English stop words such as “in” can be skipped when the description matches another term. “Harbor Club” with description “Sailing trips” matches `ha sailing`.

Exact names rank first, then prefixes, then other matches in the existing sort order.
Topic relevance also counts slug prefixes. Topic and community cursors carry the tier.
The command dialog folds localized page labels and the typed query before comparing them.
