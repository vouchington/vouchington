# Feed cards

- Report appears only in the kebab; Discuss belongs in action-row `NewsDiscussMenu`, never the kebab.
- Summary thumbnails require excerpts and `/sideload/` URLs; video items omit them. `VideoEmbed.thumbnailUrl` is `/sideload/` or undefined, never raw `item.data.thumbnail_url` fallback.
- Header labels and CategoryChips wrap (`flex-wrap`), so no tag is clipped; action rows scroll
  horizontally, never `flex-wrap`. RSS category management is dialog-only, never full-page tags routes.
- Podcast players receive `showHref: topicHref(item.rss_feed.topic, 'latest')`, episode-first `coverArtUrl`, and `episodeId: item.id`.
- `/news`, `/videos`, and `/podcast-episodes` share `media-item-listing-page.tsx`. Keep topic search, the PeerTube action, add-source kind, and the news `data-pw` on the route page.
- A feed item looks the same in compact, card, full-article and modal views. Reuse `NewsItemHeader` and
  `NewsItemActions` in each: Hacker News references are always the `HackerNewsReferencesMenu` dropdown
  right after the date, and action buttons are left aligned. Change the shared component, never one view.
