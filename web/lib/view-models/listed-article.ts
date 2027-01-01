import type { RssFeedItemResponseBody } from '@/types/api-responses'
import type { MediaListing } from './media-listing'

type ListedArticles = Pick<
  MediaListing,
  | 'rss_feed_items'
  | 'rss_feed_item_elections'
  | 'rss_feed_item_content_html'
  | 'rss_feed_item_thumbnail_url'
  | 'rss_feed_item_embeds'
  | 'election_votes'
  | 'bookmarks'
>

/** One article of a loaded list, in the shape the article endpoint returns. */
export function listedArticle(
  list: ListedArticles,
  id: string,
): RssFeedItemResponseBody | undefined {
  const item = list.rss_feed_items[id]
  if (!item) return undefined
  const thumbnailUrl = list.rss_feed_item_thumbnail_url?.[id]
  const embed = list.rss_feed_item_embeds?.[id]
  const bookmarks = list.bookmarks?.[id]
  return {
    rss_feed_item: item,
    rss_feed_item_election: list.rss_feed_item_elections[id] ?? null,
    content_html: list.rss_feed_item_content_html?.[id] ?? null,
    rss_feed_item_thumbnail_url: thumbnailUrl ? { [id]: thumbnailUrl } : {},
    rss_feed_item_embeds: embed ? { [id]: embed } : {},
    election_vote: list.election_votes?.[id],
    bookmarks: bookmarks ? { [id]: bookmarks } : {},
  }
}
