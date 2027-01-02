# RSS Feed Crawling

Prioritized, tiered crawl scheduling for RSS feeds. Tier cutoffs, SLAs, and the dispatch budget are
read from the view SQL and the `rss-feed-crawl-config` DynamicConfig key.

## Decisions

- **Priority is relative, not a promise.** Every enabled feed is crawled periodically, and
  following a feed improves its relative priority. It is not a public or guaranteed crawl SLA;
  capacity, percentile tiers, queue priority, and dispatcher policy remain the scheduling authority.
- **The score and tiers are baked into a materialized view.** Computing the percentile once at
  refresh time, never per dispatch, keeps the dispatcher cheap. The score dampens very large
  follower counts, and follower counts route through the canonical feed so a redirected feed's
  followers credit the enabled one, counted once per user.
- **Paid followers weigh more**, only while the membership is current, and entitlement lifecycle is
  decided by the shared current-paid-memberships view so tier selection cannot fan out demand.
- **New feeds default to the lowest tier** and are still dispatched, so a fresh feed is never missed
  before the next view refresh.
- **Due feeds get dispatch capacity before backfill.** A view refresh can move a feed between
  lanes during a stalled run; the next scheduled run reconsiders it.
- **Explicit refreshes are never dropped** behind a queued normal fetch: requested and forced
  fetches carry their own dedup behavior.
- **Conditional GET is withheld when no replayable crawl body remains**, because a 304 would
  otherwise starve item updates after the crawl history partition is dropped.
- **Missing chapter metadata waits for a changed feed.** Existing items missing podcast chapters
  stay that way while the feed is unchanged. Unchanged responses do not re-upsert items; chapter
  metadata is refreshed when the feed changes.
- **A WebSub push is only a hint to fetch.** When a feed advertises a hub, we subscribe to it. A
  signed delivery queues the normal fetch of the feed's own URL, and its body is never parsed, so a
  hub cannot add or change items. Polling continues on the same schedule, because hubs lose
  deliveries and end subscriptions without notice. YouTube channel feeds advertise no hub, so
  theirs is built in. `rss-feed-websub-config` holds the switch, which starts off, and the limits.
- **Our own feeds push through a public hub.** The unfiltered post and news feeds, and the feed of
  one topic or member with at most a post type, name a WebSub hub. Other filters name none, because
  each combination would need its own ping. The hub fetches the feed from our edge, so a ping waits
  until the edge and search caches have expired, and the edge never serves an expired feed while refreshing.
  If the backend fails, the edge can still serve an expired feed (`stale-if-error`). A new news item
  source triggers a ping. Editing an existing item’s title or description alone does not. An
  anonymous post never pings its author's feed, because the hub would learn who wrote it.
  `rss-websub-publisher-config` holds the switch, which starts off, and the hub.
- **Oversized item content is not saved on the item.** A body field over the limit in
  `rss-feed-item-ingestion-config` is dropped, and the item keeps its other text, such as its
  description. The field is never cut short, because half an HTML document is not valid HTML.
  Crawl history still keeps the feed as it was fetched until retention removes it.

## Related

- [RSS feeds queue](../../overview/architecture/queues/README.md)
- [Partition retention](../../overview/architecture/partitioning-strategy.md)
