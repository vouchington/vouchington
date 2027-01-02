# Feeds

Personalized post and RSS feed item feeds for logged-in users. Feeds are filtered by the user's follow graph, mute/block lists, and vote scores. Posts support both chronological (`sort=new`) and trending (`sort=hot`) ordering.

## News reading views

Feed, topic and community lists return the text of every article they list, in every view. The [compact view](news-compact.png) opens articles in a modal and the [inline view](news-inline.png) shows them in full, both from that data, so reading never waits for another article request. A reader's own lists (saved, hidden, viewed) carry no text, so their modal loads each article. Where a list groups stories (news, video and podcast lists), the inline view shows each source of a story in full; topic pages only link to the other sources. The browser remembers the selected view.

Only inline reading saves read marks as the reader scrolls past article ends. Mark unread stops tracking that article until the reader opens it again. Pending marks are sent when leaving the view, with the original viewer ID checked against the authenticated session.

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

The Posts Communities feed (`follow_communities`) lists approved posts from every community the viewer has joined, including private ones. Membership is the signal because there is no separate "follow community" action: a virtual follow brings in the topics and sources on a community's lists, not its posts. An active ban hides the community even while the membership row remains. Shares are left out, since a shared post reaches the viewer through a person.

In News, Communities (`follow_communities`) shows articles matching sources or topics on lists selected through **Follow community news**. Joining alone does not subscribe you. Direct follows alone do not qualify an article for this feed. Public lists need no membership. Private lists require active membership.

An active ban stops that community’s lists from contributing News matches and Posts topic follows. A direct topic follow still works independently. Muting a public community’s news continues to hide matches after a ban.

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

The other followed members come from the feed's own walk window, a fixed multiple of the page read from the page cursor, not from a story-side walk. That bounds the read, so **a followed member outside the window does not appear in the expansion**, and a viewer who follows few of a story's sources can see only the matched item. Placement is unchanged and siblings never become their own rows. The ranking and the full rules are in [`getFeedStoryExpansions`](../../../backend/services/stories/story-expansions.mts); the limits are in the `story-related-items-config` dynamic config.

The [topic follow limit](../../../backend/services/entity-relations/relation-limits-config.mts) controls how many active follows a user can create (10,000 by default, 50,000 maximum). A single topic can have any number of [aliases](../../../backend/services/topics/aliases.mts), so the follow limit cannot bound the number of alias keys an RSS page needs to inspect.

The RSS feed uses keyed lookups for direct follows with at most 100 recent links. It also bounds each batch of topic IDs and alias IDs separately (`rss-feed-items-work-config.feed_alias_key_cap`, default 250, maximum 500). An unmatched alias consumes no link budget. Exceeding any of these read limits switches the page to publication order and leaves all follows eligible. Community lists always use publication order.

Both paths merge with shares under one inspection cap before checking eligibility and story placement. When the cap ends a page before a matching lookahead, the cursor advances past the last inspected delivery, including on an empty page.

Story expansion starts at the request cursor and uses its own scan budget regardless of the page strategy. Its publication index walk counts candidate IDs that pass the cursor and horizon bounds. A window cut short by the scan limit can yield fewer siblings.

The [explain scenario](../../../backend/scripts/explain-analyze/run-scenarios/rss-feed-story-expansion.mts) logs how many rows the window needs to reach the followed siblings.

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
