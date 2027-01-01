// Fields a reply sends that no contract lists, each with the reason it is not yet in a contract or
// out of the reply. Keys are `METHOD:template` and then the field path as the check reports it.

// `view_rss_feeds` selects this, no client reads it, and dropping it means changing the view or
// every service that serves a feed.
const RSS_VIEW_COLUMN = 'column of the RSS feed view that no client reads'

const feedColumns = (...feeds: string[]) =>
  Object.fromEntries(feeds.map(feed => [`${feed}.canonical_rss_feed_id`, RSS_VIEW_COLUMN]))

export const RESPONSE_CONTRACT_EXEMPTIONS: Readonly<
  Record<string, Readonly<Record<string, string>>>
> = {
  'GET:/api/v1/hostnames/:id': feedColumns('.rss_feeds[]'),
  'GET:/api/v1/rss-feeds': feedColumns('.results[]'),
  'GET:/api/v1/users/:idOrSlug/rss-feeds/:listType': feedColumns('.results[]'),
}
