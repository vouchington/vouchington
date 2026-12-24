# Feeds

Personalized post and RSS feed item feeds for logged-in users. Feeds are filtered by the user's follow graph, mute/block lists, and vote scores. Posts support both chronological (`sort=new`) and trending (`sort=hot`) ordering.

## Query Pipeline

The item publication window and one shared inspection cap bound the RSS page query. Longer requested ranges use the personal feed's maximum horizon. Narrower ranges remain narrower. Direct items use their publication tuple, while shares retain their independent delivery tuple and metadata. Both the target item and the share delivery must fit the requested horizon. Live item, follow or score changes can change results between requests.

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
        RM["Recent followed links for sparse follows, publication index otherwise"] --> RDirect
        RDirect["Cursor-relative direct item keys in publication order"] --> RCombined
        RS["Cursor-relative walk of recent recipient share keys"] --> RCombined
        RCombined["Merge by delivery order"] --> RCap["Apply one shared inspection cap"]
        RCap --> RE["Check delivery eligibility and direct story placement"]
        RR["Follow and exclusion relations"] --> RE
        RE --> RFinal["Return page and lookahead or continue after the last inspected key, even on an empty page"]
    end
```

## Filtering

- **Post types**: Filter by discussion, review, article, etc. The default feed excludes `article`, `comment`, and `topic_recommendation` post types. Articles are staff-created content and do not appear in user feeds by default — they are browsable at `/articles`. Comments only show from followed users.
- **Time range**: Personalized RSS applies its maximum recent-publication horizon to longer selections; a shorter selection stays shorter. Post feeds retain their own time-range semantics.
- **Hidden content**: Posts/items related to muted or blocked topics, users, or RSS feeds are excluded.
- **RSS-specific**: The [RSS page query](../../../backend/services/feeds/rss-feed-items/get-ids/build-page-query.mts) composes `appendRssFeedItemLocalFilters` and `appendRssFeedItemRelatedFilters` for direct and shared deliveries. It requires a nondeleted item and at least one active, nondeleted source that is neither muted nor excluded by publisher topic. It applies hidden item, topic, and hostname exclusions and related-post, media, text, source-topic, and hashtag filters. A `topic_ids` source match itself must be active and nondeleted, so an item with an unrelated active source cannot pass through a disabled or deleted matching source. This intentionally does not require global discoverability: users can still receive items from feeds they follow when those feeds are hidden from public discovery. `has_related_posts` shows only items with/without linked discussion posts.
- **RSS suppression (global feed only)**: Items whose every source feed is globally suppressed — either by admin flag or because the owning topic's `votes_score_net` is below the global threshold — are hidden from the global feed. Personal feeds are **not** filtered this way: users who follow a suppressed feed still see items in their personal feed. See Admin Suppression for threshold configuration.

## Community posts

The Communities feed (`follow_communities`) lists approved posts from every community the viewer has joined, including private ones. Membership is the signal because there is no separate "follow community" action: a virtual follow brings in the topics and sources on a community's lists, not its posts. An active ban hides the community even while the membership row remains. Shares are left out, since a shared post reaches the viewer through a person.

Following (`any`) lists the same community posts among everything else the viewer follows. There is no per-community limit or reordering: New, Hot and Best are the only orderings, so a busy community can fill a page. In New, a post needs only to clear the minimum score that followed people's posts do. Hot and Best list only posts with a positive score, as in every feed. The People and Topics feeds leave community posts out.

Membership can reject long runs of posts, so newest-first reads each joined community from its own index range and checks eligibility only until the page fills. Every community reads one page. Those that filled it then share the inspected-row cap, so a busy community gets the rows that quiet ones leave. Half of the cap is split by how often they post, so a busy community reaches further back. The other half is split evenly, so a burst in one community cannot take the rows of the others. This matters for a filtered read, which has to look further back to fill its page. A page ends where the first community that used all its rows stopped, because older posts there were not read yet, and the next page continues from that point. A page reads at most about the cap plus one page for each community. This bounds how much a page reads, not how many posts of one community it shows. Comments are left out of the walk unless the request asks for them, so a busy thread cannot use up the cap. Hot ranks across the whole site under the same cap, so a viewer in quiet communities can get a short or empty page with a continuation.

## Accepted visibility limits

- **User:** post readers check community bans on the replica: direct links, search and feeds. A newly banned member can read a private community's posts until the replica catches up. They could read the same posts just before the ban, so a primary read for every page of private posts is not worth its cost. The community page and profile collections check the ban on the primary.
- **User:** a page that stops at its inspected-row cap continues from the last row it inspected, which can be a post the viewer may not see. The cursor is encoded, not encrypted, so that row's id and its time or score are readable, but never its content. The same applies to RSS items. Encrypting cursors would add a key and its rotation to hide those values.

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

The [topic follow limit](../../../backend/services/entity-relations/relation-limits-config.mts) controls how many active follows a user can create (10,000 by default, 50,000 maximum). A single topic can have any number of [aliases](../../../backend/services/topics/aliases.mts), so the follow limit cannot bound the number of alias keys an RSS page needs to inspect.

The RSS feed uses keyed lookups for direct follows with at most 100 recent links. It also bounds each batch of topic IDs and alias IDs separately (`rss-feed-items-work-config.feed_alias_key_cap`, default 250, maximum 500). An unmatched alias consumes no link budget. Exceeding any of these read limits switches the page to publication order and leaves all follows eligible. Community lists always use publication order.

Both paths merge with shares under one inspection cap before checking eligibility and story placement. When the cap ends a page before a matching lookahead, the cursor advances past the last inspected delivery, including on an empty page.

Story expansion starts at the request cursor and uses its own scan budget regardless of the page strategy. Its publication index walk counts candidate IDs that pass the cursor and horizon bounds. A window cut short by the scan limit can yield fewer siblings.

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
