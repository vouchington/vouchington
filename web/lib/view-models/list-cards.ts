import type { ListItemsResponseBody, ListsFeedResponseBody } from '@/types/api-responses'
import type { CardEntities } from '@/types/api-responses/lists'
import type { SharesPage } from '@/lib/api/server/user-shares'
import type { MediaListing } from './media-listing'

// The list ranks entries by addition time. A story must not pull a different article
// into the list, or collapse two articles that a curator added separately.
export function projectListCards(page: ListsFeedResponseBody) {
  return projectListItems(page, id => page.list_items[id]!.list_name, 'feed')
}

export function projectListItems(
  page: ListItemsResponseBody,
  listName: (id: string) => string,
  surface: 'detail' | 'feed' = 'detail',
) {
  const entries = page.results.flatMap(({ id }) => {
    const item = page.list_items[id]
    if (!item) return []
    const { entity_id, item_type, list_id, created_at } = item
    const list_name = listName(id)
    const post = item_type === 'post' ? page.posts[entity_id] : undefined
    if (item_type === 'post' ? !post : !page.rss_feed_items[entity_id]) return []
    if (surface === 'feed' && page.bookmarks?.[entity_id]?.hide && post?.post_type !== 'comment')
      return []
    const commentHref = post?.post_type === 'comment' ? item.path : undefined
    return [{ id, entity_id, item_type, list_id, list_name, created_at, commentHref }]
  })
  return projectCards(page, entries)
}

export function projectShares(page: SharesPage) {
  const entries = page.results.map(share => {
    if ('unavailable' in share) return { id: share.id, item_type: 'unavailable' as const, share }
    return {
      id: share.id,
      item_type: share.entity_type,
      entity_id: share.entity_id,
      share,
      commentHref: share.path,
    }
  })
  return projectCards(page, entries)
}

type CardEntry =
  | { id: string; item_type: 'rss_feed_item' | 'post'; entity_id: string; commentHref?: string }
  | { id: string; item_type: 'unavailable' }

function projectCards<T extends CardEntry>(
  page: CardEntities & Pick<MediaListing, 'page_info'>,
  entries: T[],
) {
  const results: MediaListing['results'] = entries.flatMap(entry => {
    if (entry.item_type !== 'rss_feed_item') return []
    const item = page.rss_feed_items[entry.entity_id]
    if (!item) return []
    return [
      {
        __entity_type: 'rss_feed_item' as const,
        id: item.id,
        published_at: item.published_at,
        story_id: null,
      },
    ]
  })
  return {
    results,
    entries,
    page_info: page.page_info,
    bookmark_batch_limit: page.bookmark_batch_limit,
    bookmarks: page.bookmarks,
    election_votes: page.election_votes,
    rss_feed_items: page.rss_feed_items,
    rss_feed_item_elections: page.rss_feed_item_elections,
    rss_feed_item_thumbnail_url: page.rss_feed_item_thumbnail_url,
    rss_feed_item_embeds: page.rss_feed_item_embeds,
    rss_feed_item_hacker_news_references: {
      ...page.post_hacker_news_references,
      ...page.rss_feed_item_hacker_news_references,
    },
    rss_feed_item_content_html: page.rss_feed_item_content_html,
    related_posts_by_url_id: page.related_posts_by_url_id,
    posts: page.posts,
    posts_metrics: page.posts_metrics,
    post_elections: page.post_elections,
    communities: page.communities,
    post_link_embeds: page.post_link_embeds,
    markdown_to_html: page.markdown_to_html,
  }
}

export type ListCardsPage = ReturnType<typeof projectListCards>
