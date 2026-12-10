# Feeds

Personalized post and RSS feed item feeds for logged-in users. Feeds are filtered by the user's follow graph, mute/block lists, and vote scores. Posts support both chronological (`sort=new`) and trending (`sort=hot`) ordering.

## Query Pipeline

The item publication window bounds the RSS read instead of a candidate budget. Longer requested ranges use the personal feed's maximum horizon; narrower ranges remain narrower. Direct items use their publication tuple, while shares retain their independent delivery tuple and metadata. Both the target item and the share delivery must fit the requested horizon. Live item, follow or score changes can change results between requests.

```mermaid
flowchart TD
    subgraph Posts["Post feed - getPostFeedIds (sort=new default, or hot)"]
        PR["Relation CTEs: followed_users/topics, excluded_users/topics, hidden_posts, excluded_hostname_ids"] --> PE
        PE["eligible_posts (inlined): visibility, mute/block, hostname block, post_type, search filters"] --> PWalk
        PWalk{"Sort"}
        PWalk -- new --> PNew["Direct arm by id DESC + share arm by sort_at DESC, each LIMIT page+1"]
        PWalk -- hot --> PHot["Stable post-rank walk, then eligibility and delivery probes"]
        PWalk -- best --> PBest["Score index walk: votes_score_sort DESC, id DESC LIMIT page+1"]
        PNew --> PCursor
        PHot --> PCursor
        PBest --> PCursor
        PCursor["Result lookahead or inspected-row continuation -> opaque keyset cursor"]
    end

    subgraph RSS["RSS item feed - getRssFeedItemFeedIds"]
        RR["Follow and exclusion relations"] --> RM
        RR --> RE
        RM["Cursor-relative RSS item walk with indexed source OR topic membership"] --> RD
        RD["Visibility, score, search, media and related-post filters"] --> RW
        RW["Indexed check for a newer matching story member, then ordered page + lookahead"] --> RCombined
        RE["Eligible recent recipient shares, ordered page + lookahead"] --> RCombined
        RCombined["Direct and shared deliveries = UNION ALL"] --> RFinal
        RFinal["Delivery order -> page + lookahead"]
    end
```

## Filtering

- **Post types**: Filter by discussion, review, article, etc. The default feed excludes `article`, `comment`, and `topic_recommendation` post types. Articles are staff-created content and do not appear in user feeds by default — they are browsable at `/articles`. Comments only show from followed users.
- **Time range**: Personalized RSS applies its maximum recent-publication horizon to longer selections; a shorter selection stays shorter. Post feeds retain their own time-range semantics.
- **Hidden content**: Posts/items related to muted or blocked topics, users, or RSS feeds are excluded.
- **RSS-specific**: `appendRssFeedItemEligibilityFilters` owns the shared item predicate for direct and shared delivery paths: nondeleted item, at least one active/nondeleted source that is not muted or publisher-topic-excluded, hidden/topic/hostname exclusions, related-post, media, text, source-topic, and hashtag filters. A `topic_ids` source match itself must be active and nondeleted, so an item with an unrelated active source cannot pass through a disabled or deleted matching source. This intentionally does not require global discoverability: users can still receive items from feeds they follow when those feeds are hidden from public discovery. `has_related_posts` shows only items with/without linked discussion posts.
- **RSS suppression (global feed only)**: Items whose every source feed is globally suppressed — either by admin flag or because the owning topic's `votes_score_net` is below the global threshold — are hidden from the global feed. Personal feeds are **not** filtered this way: users who follow a suppressed feed still see items in their personal feed. See Admin Suppression for threshold configuration.

## Share Actions

Users can share posts or RSS feed items with their followers. Share requests persist a bounded follower-distribution intent and workers fan it out in chunks to `post_feed_shares` and `rss_feed_item_feed_shares`. Only public, broadly-visible posts can be shared, users cannot share their own posts, and shared post deliveries still respect the post's current broadcast audience if the creator later tightens visibility.

## Performance Notes

- The post feed composes viewer-aware publication eligibility once per candidate and resolved root. Topic membership stays keyed to each candidate post so a large proxy topic list cannot turn it into a scan of unrelated post-topic relations.
- Post feeds reuse one eligibility builder for direct candidates and distinct share targets; the
  [EXPLAIN gates](../../development/postgresql/explain-analyze/README.md) bound target probes and
  reject delivery joins that repeatedly rescan the eligible-target spool.
- Descendant-topic RSS feed search deduplicates matching topic keys before probing live feeds by
  topic. The keyed lookup avoids prepared plans that scan enabled feeds to test a descendant
  set. It adds a small lookup cost when PostgreSQL would already choose the topic index; searches
  requiring every topic retain separate membership checks.

## Story Clustering

RSS feed items are grouped into stories — first-class entities representing a single news event covered by multiple outlets. The story-clustering Choice classifier decides whether to cluster using heuristics (e.g., rumors ≠ announcements) and fails closed on a low-confidence or malformed answer. Share deliveries remain independent events.

Search and the personalized feed place a story differently, on purpose:

- **Global recency search** lists a story once, at its global winner among discoverable members: the story's official item, then the highest vote score (`COALESCE(votes_score_sort, 0)`), then the highest id. Eligibility is the request's own filters and ignores the page cursor, so the winner is the same on every page. An ineligible official item cannot veto the fallback. The official item is a key lookup. Each row asks only about itself: it is listed when it is the eligible official item, or, when there is none, when no eligible member ranks above it. That probe is a row-comparison index condition on `idx_rss_feed_items__story_id__votes_score_sort__id`, so each probe reads only the members above its row and stops at the first eligible one. That bounds the work per probe, not the total: the probe runs once per candidate row, and higher-ranked members that fail the request's filters (for example, members outside a requested feed) are read again by every candidate's probe, so total work grows with the number of candidates times those ineligible members. Because each row asks only about itself, the per-probe cost is the same in custom and generic plans. The lookups are composed from `storyOfficialItemIdSql`, `storyMemberRankedAboveSql` and `andStoryMemberEligibility` in `@modules/feed-query-builders`.
- **Personalized feeds** place a story at its newest eligible member matching the viewer's follows, using the feed's normal score minima. Official status and vote score do not choose that member. The feed does not look up a per-viewer winner: a candidate is hidden when a newer matching member exists, a probe that ignores the page cursor and uses `idx_rss_feed_items__story_id__published_at__id`. A newer matching member suppresses its older sibling on every page. A nonmatching or ineligible member cannot veto the matched fallback. Story suppression uses the same source-specific score minima as ordinary candidates; it adds no positive-net requirement. Indexed proxy-community membership checks start from the viewer's follows.

**Story expansion on the personalized feed.** For each story that a direct delivery places on a returned page, the feed response adds `story_expansions[story_id].item_ids`: `[official, X, ...up to K other members the viewer follows]`, where `X` is the feed's matched item. `story_member_pages` is unchanged, so released clients keep reading the newest-members previews. The official item (`stories.official_rss_feed_item_id`, a key lookup) is shown even when the viewer does not follow its source, but it must pass the viewer's mutes, hidden items and blocked or excluded hostnames, one and the same source of it must be unmuted and either discoverable or followed by the viewer, and it is omitted when it equals `X`. A story that reaches the page only through a share delivery gets no `story_expansions` entry, so clients must not assume every returned story has a key.

**User:** the K followed members come from the feed's own walk window, not from a story-side walk. The window is the next `feed_expansion_window_pages` pages (page size times that multiple) of the viewer's eligible direct items from the page cursor, read with the page's own candidate predicate (follows, score minima, mutes, hides, blocks and the request's filters) and without the newer-sibling probe, so a story's older members that the page collapses into one row are read here. Each placed story's members in the window, excluding `X` and the official item, are ranked `COALESCE(votes_score_sort, 0) DESC, id DESC` and the first K are kept. Placement is unchanged and siblings never become their own rows. The window is a fixed bounded multiple of the page, never the whole story: **a followed member outside the window does not appear in the expansion**. `feed_expansion_limit` (K, 0 to 10, default 3; K = 0 shows only the official item and `X`) and `feed_expansion_window_pages` (1 to 10, default 1) and `feed_expansion_window_scan_limit` (1 to 5000, default 500) come from the `story-related-items-config` dynamic config. The lookup is `getFeedStoryExpansions` in `backend/services/stories/story-expansions.mts`; the window is `buildFeedStoryWindowCte` in `backend/services/feeds/rss-feed-items/get-ids/story-window.mts`.

**Agent:** the window default is one page, chosen during the user's quiet hours and to be confirmed with the user; it is reversible through the dynamic config.

The personalized page uses follow indexes for sparse direct follows. A bounded probe of recent follow links picks between keyed item lookups for sparse direct follows and the publication-ordered walk for dense follows and community lists. Both paths evaluate the same eligibility and story rules over the requested window, and both fill pages before applying the same cursor contract. The window is a second walk of the eligible stream with its own explicit bound, `feed_expansion_window_scan_limit` (1 to 5000, default 500): the inner index-only scan of `idx_rss_feed_items__published_at__id` keeps at most that many candidate ids in walk order, and only those rows are fetched and tested for eligibility. The limit counts ids that pass the scan's own predicates (the seven-day cutoffs and the cursor), so index entries that the `itemCutoffId` check rejects are read without counting toward it; it bounds the rows fetched and tested, not every index entry examined. The outer `page size x window pages` limit may let the plan stop early, but nothing guarantees it. A window cut short by the scan limit yields fewer siblings. Rows fetched and tested are therefore at most the scan limit, and fewer when the follows are dense and the plan stops early: about page size x window pages x follow sparsity.

Sparse viewers get thinner expansions at the default 500: the 1,000-member story's viewer follows 20 of 200 sources and needs more than the 500-row window to reach 3 followed siblings on the explain seed (659 to about 1,270 rows, depending on when the seed ran), so its expansion is `[X]` alone (the explain scenario logs the number each run).

On the explain seed (the 1,000-member story, a viewer who follows 20 of 200 sources, window of one page, custom and generic plans identical) the expansion query reads this much, against 0 rows for K = 0 (only the official-item key lookup, no window query):

| Page | Window            | `rss_feed_items` rows |    time |
| ---- | ----------------- | --------------------: | ------: |
| 25   | none (K = 0)      |                     0 | 0.01 ms |
| 25   | 1 page (25 items) |                   896 |  6.9 ms |
| 5    | none (K = 0)      |                     0 | 0.01 ms |
| 5    | 1 page (5 items)  |                   824 |  6.5 ms |

The `rss_feed_items` rows count each id twice (the index-only scan and the primary-key fetch), so 896 is about 435 feed rows read before the window filled; the seed reads 17 to 82 feed rows per eligible item. The scenario caps derive from the scan limit (2 reads per scanned id), not from the seed density.

Semantic search retains its separate selection path.

## Hostname URL ranking

A hostname's top URLs use the stored publication maximum so an ordered index walk can stop at the
requested boundary. Deriving that maximum at read time requires probing RSS items for every URL
on the hostname before sorting, even when the response contains only a few URLs. The maintained
maximum is therefore a measured exception to read-time aggregation.

RSS item mutations consolidate publication-maximum updates by affected URL and trigger event,
including soft-deleted items. The ranking aggregate is best effort: a concurrent downward
recomputation can miss an insertion that committed after its statement snapshot and leave the
stored maximum behind. RSS item rows still use ordinary transactional writes; the aggregate does
not add prelocks, lock-order helpers, or retries.
