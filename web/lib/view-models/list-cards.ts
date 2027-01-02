import { getPostCommentPagePath } from '@ts-shared/utils/post-paths'
import type { ListItemsResponseBody, ListsFeedResponseBody } from '@/types/api-responses'
import type { CardEntities } from '@/types/api-responses/lists'
import type { ProfileShare, SharesPage } from '@/lib/api/server/user-shares'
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
    const commentHref =
      post?.post_type === 'comment' && post.root_post_id && post.root_post_type
        ? getPostCommentPagePath(post.root_post_type, post.root_post_id, entity_id)
        : undefined
    return [{ id, entity_id, item_type, list_id, list_name, created_at, commentHref }]
  })
  return projectCards(page, entries)
}

type SharedEntry = CardEntry & Pick<ProfileShare, 'shared_at' | 'note'>

export function projectShares(page: SharesPage, owner: boolean) {
  const entries = page.results.flatMap<SharedEntry>(item => {
    const { id, shared_at, note } = item
    if ('unavailable' in item)
      return owner ? [{ id, item_type: 'unavailable', shared_at, note }] : []
    return [{ id, item_type: item.entity_type, entity_id: item.entity_id, shared_at, note }]
  })
  return projectCards(page, entries)
}

type CardEntry =
  | { id: string; item_type: 'rss_feed_item' | 'post'; entity_id: string; commentHref?: string }
  | { id: string; item_type: 'unavailable' }

function articleResults(
  entries: CardEntry[],
  items: CardEntities['rss_feed_items'],
): MediaListing['results'] {
  return entries.flatMap(entry => {
    if (entry.item_type !== 'rss_feed_item') return []
    const item = items[entry.entity_id]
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
}

function projectCards<T extends CardEntry>(
  page: CardEntities & Pick<MediaListing, 'page_info'>,
  entries: T[],
) {
  return {
    results: articleResults(entries, page.rss_feed_items),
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
export type SharedCardsPage = ReturnType<typeof projectShares>

export function withoutWithdrawnShares(page: SharedCardsPage, removed: ReadonlySet<string>) {
  if (!removed.size) return page
  const entries = page.entries.filter(entry => !removed.has(entry.id))
  // Two shares can point at one article. Keep it in Next until the last share goes.
  return { ...page, entries, results: articleResults(entries, page.rss_feed_items) }
}
