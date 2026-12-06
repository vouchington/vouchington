# Stories

- RSS story-post creation requires `rss_feeds.is_discoverable = TRUE`: call
  `assertRssFeedItemIsDiscoverable()`/`assertStoryIsDiscoverable()` at the route boundary after
  `requireAuthAndRateLimit`, before service primitives, never inside `prepareStoryPost`. Link posts
  accept any non-blocked URL without this gate.
- `prepareStoryPost` never calls an LLM inline; single-item discussion uses `prepareLinkPost`.
- Admin assignment/removal awaits `refreshStoryPostForStory(storyId)` before cache invalidation;
  best-effort clustering may fire-and-forget. Refresh is a no-op without an existing story post.
