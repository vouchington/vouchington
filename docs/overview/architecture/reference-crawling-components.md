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

The steps and their order are in `backend/services/crawls/crawl-url/`. These choices are deliberate:

- **robots.txt.** HTTP 4xx from robots.txt allows the crawl (RFC 9309 unavailable). Exhausted HTTP 5xx
  and network errors disallow it for a short period (RFC 9309 unreachable) unless a cached body is
  still valid. Unexpected runtime exceptions, such as parsing bugs, disallow it.
- **Google Web Risk** runs only after the local blocklist, rate-limit, robots and crawler-rule checks
  pass. Provider failures and rate limits fail open; a risky verdict blocks the registrable domain
  locally.
- **Unused bodies are cancelled.** Non-429 4xx bodies are never read, so a stalling error response
  cannot hold a worker or turn into a timeout retry. Redirect bodies are cancelled because only status
  and headers determine routing; an unused body must not prevent following the destination.
- **noindex pages** are stored with empty markdown and no embeddings, but still upload a snapshot.
- **Embeds** come from the already-extracted document, with no second fetch. The crawl ID is enqueued
  on `crawl_embeds` only after the crawl is stored, and its I/O worker resolves remote oEmbed under the
  destination host's own ordering.
- **Snapshots are short-lived.** An unchanged page skips the upload only while the previous snapshot
  is inside the lifecycle window, and conditional request headers are withheld after it, so a stale
  snapshot forces a full-body refresh.
- **Boilerplate extraction** samples recent raw-body HTML in S3. Crawl-ID discovery and snapshot
  inspection share a read budget so a partition merge cannot read an entire URL history ahead of the
  batch. An uninspected crawl ID can survive a continuation, which preserves progress even at the
  smallest configured budget.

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

Each URL is crawled by exactly one pipeline. The HTML dispatchers explicitly exclude URLs owned by RSS feeds and referral links, so routing stays mutually exclusive.

## Referral Link Crawling

Referral links use a full HTML crawl with markdown and no embeddings. A hostname's `automation`
crawler type is for client-side rendered pages; `fetch` uses the standard crawler.
