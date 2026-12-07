# Crawling Architecture reference

[Back to Crawling Architecture](crawling.md)

## Components

Hostname URL ranking uses transactionally maintained URL metadata rather than item-history reads
on the request path. A recent-window refresh would change the exact ranking when an older item
changes URL or publication date. Removing or moving the newest item therefore finds the remaining
maximum through an ordered probe in each item partition; only the affected URL projection is
locked. Soft deletion keeps an item's publication contribution, matching the historical ranking
contract, while hard deletion removes it. The [canonical RSS creator](../../../backend/data-stores/psql/migrations/0080-00-00-rss-feeds-items.sql)
owns these write invariants.

## Crawl Pipeline

For each URL crawl:

1. **Guard checks** — skip if `hostname.is_blocked = true` or `hostname.is_crawlable = false`, or while the hostname's [network backoff](reference-crawling-error-handling.md#network-backoff) is open (after it expires only the claimed probe proceeds)
2. **Domain rate limit check** — skip (throw `CrawlerRateLimitError`) if domain has an active 429 lock in Valkey
3. **robots.txt check** — skip if `isUrlCrawlable()` returns false. HTTP 4xx from robots.txt is ALLOW (RFC 9309 unavailable). Exhausted HTTP 5xx and network errors are complete disallow for a short period (RFC 9309 unreachable) unless a cached robots.txt body is still valid. SSRF-rejected robots.txt targets are disallowed before the request. Unexpected runtime exceptions (for example parsing bugs) are disallowed.
4. **Crawler rule lookup** — fetch per-hostname rules (`css_selectors_to_remove`, `link_*_to_remove`)
5. **Google Web Risk** — optional lookup runs only after local blocklist, rate-limit, robots, and crawler-rule checks pass. Provider failures/rate limits fail open; risky verdicts block the registrable domain locally.
6. **Conditional HTTP fetch** — send `If-None-Match`/`If-Modified-Since` from last successful crawl; non-429 4xx error bodies are cancelled without reading, parsing, or snapshotting so a stalling error response cannot hold a worker or turn into a timeout retry
7. **Redirect handling** — follow up to 10 hops; 301/308 redirects set `canonical_url_id`; loops detected via visited URL set; redirect targets that normalize to the source URL are treated as self-redirects. Redirect bodies are cancelled before handoff because only status and headers determine routing; an unused body must not prevent following the destination.
8. **noindex detection** — check `<meta name="robots">` and `X-Robots-Tag`; noindex pages stored with empty markdown, no embeddings
9. **Embed extraction** — pass the already-extracted document to `@vouchington/embeds` (no second
   document fetch or remote oEmbed request), store the normalized local `embed_metadata` and the
   crawl-local `embed_oembed_url` candidate.
10. **Content storage and handoff** — store `markdown`, `title`, `links`, `meta_tags`, `language`, the
    crawl's nullable normalized `embed_metadata`, and its optional endpoint. Only after that write,
    enqueue the durable crawl ID on `crawl_embeds`; its I/O worker applies destination-host ordering,
    retries remote oEmbed, conditionally updates that exact crawl, and records
    `embed_oembed_resolved_at`. `html_snapshot_uploaded_at` records when the crawl actually writes a
    snapshot.
11. **S3 upload** — raw HTML bodies are uploaded to short-lived S3 snapshots when the origin returns a body, including noindex pages; snapshot keys are hash-based (`hostname/urlId/htmlSha256`), so unchanged pages skip the PUT only while the previous snapshot is still inside the lifecycle window. Conditional request headers are also withheld after that window so stale snapshots force a full-body refresh.
12. **Boilerplate extraction** — recent raw-body HTML in S3 supplies the samples; parsed crawl
    history keeps its separate database retention. Hostname cycles distribute work across scheduled
    runs while continuations finish interrupted work. Crawl-ID discovery and exact snapshot
    inspection share a read budget so a partition merge cannot read an entire URL history ahead of
    the batch. An uninspected crawl ID can survive a continuation, preserving progress even at the
    smallest configured budget.
13. **Canonical URL** — extract from `<link rel="canonical">`, create/link URL entry, and skip links that normalize to the current URL row
14. **Embeddings** — chunk markdown via `@services/ai-chunking`, reuse existing embeddings by SHA256, enqueue OpenAI jobs for new chunks

Canonical URL references target terminal roots through a database foreign key. Rewrites move
incoming aliases before changing a root, so concurrent rewrites cannot commit cycles or indirect
chains. Readers resolve the terminal reference directly; unrelated URLs do not share a rewrite
mutex. Conflicting rewrites retry their complete transaction against the current roots.

RSS feed and item foreign keys to URLs check existence at commit. Their triggers first write
the URL's feed rank or latest publication time, so concurrent inserts do not acquire shared
FK locks and then upgrade them while updating the generated root key. URL deletion cascades
remain immediate, and a transaction cannot commit a missing URL reference.

The crawl URL handler on the shared CPU queue stores crawl output through the crawl service and
returns only a small crawl reference to GlideMQ. It must not return full crawl rows because
`markdown`, `links`, and `meta_tags` can exceed GlideMQ's serialized return-value limit. URL and
referral crawls for one hostname share an ordering key and rate window across their handlers.

## URL variants

- **URL variants share one page** — Variants of a page that differ only by scheme, `www.`/`m.` host prefix, or tracking parameters link to one canonical page, so crawl and embed data accumulate in one place; a trailing slash is significant, so `/feed` and `/feed/` stay separate pages. An authoritative permanent redirect to a same-page variant makes that variant the canonical root.

## URL Crawl Routing And Exclusivity

```mermaid
flowchart TD
  U[Incoming URL] --> R{RSS feed URL?}
  R -- yes --> RSS[RSS feed crawler]
  R -- no --> L{Active referral link?}
  L -- yes --> REF[Referral link crawler]
  L -- no --> HTML[HTML crawl pipeline]
  HTML --> H1[crawl_tier1_dispatcher]
  HTML --> H2[crawl_tier2_dispatcher]
  HTML --> HH[crawl_urls_per_hostname_dispatcher]
```

Each URL is crawled by exactly one pipeline. The HTML dispatchers explicitly exclude URLs owned by RSS feeds and referral links, so routing stays mutually exclusive.
