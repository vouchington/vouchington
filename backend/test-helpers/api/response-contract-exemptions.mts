// Fields a reply sends that no contract lists, each with the reason it is not yet in a contract or
// out of the reply. Keys are `METHOD:template` and then the field path as the check reports it.

// `view_rss_feeds` and `view_rss_feed_items` select these, no client reads them, and dropping them
// means changing the views or every service that serves a feed.
const RSS_VIEW_COLUMN = 'column of an RSS view that no client reads'

const feedColumns = (...feeds: string[]) =>
  Object.fromEntries(feeds.map(feed => [`${feed}.canonical_rss_feed_id`, RSS_VIEW_COLUMN]))

const itemColumns = (item: string) => ({
  [`${item}.url_hostname_id`]: RSS_VIEW_COLUMN,
  ...feedColumns(`${item}.rss_feed`, `${item}.rss_feed_sources[]`),
})

export const RESPONSE_CONTRACT_EXEMPTIONS: Readonly<
  Record<string, Readonly<Record<string, string>>>
> = {
  'GET:/api/v1/hostnames/:id': feedColumns('.rss_feeds[]'),
  'GET:/api/v1/rss-feeds': feedColumns('.results[]'),
  'GET:/api/v1/stories/:id': itemColumns('.rss_feed_items{*}'),
  'GET:/api/v1/users/:idOrSlug/rss-feed-items/:listType': itemColumns('.results[]'),
  'GET:/api/v1/users/:idOrSlug/rss-feeds/:listType': feedColumns('.results[]'),
}
