import { makeRssFeedItem } from '@/test-helpers/api-responses'
import { basePost } from '@/test-helpers/components/posts/post-detail-rendering-fixture'
import type { ListsFeedResponseBody } from '@/types/api-responses'

export function listsPage(ids: string[], cursor: string | null = null): ListsFeedResponseBody {
  const page: ListsFeedResponseBody = {
    results: ids.map(id => ({ __entity_type: 'list_item', id })),
    list_items: {},
    posts: {},
    posts_metrics: {},
    rss_feed_items: {},
    rss_feed_item_elections: {},
    page_info: { has_next_page: Boolean(cursor), end_cursor: cursor, start_cursor: null },
  }
  for (const [index, id] of ids.entries()) {
    const article = id.startsWith('article')
    page.list_items[id] = {
      __entity_type: 'list_item',
      id,
      entity_id: id,
      item_type: article ? 'rss_feed_item' : 'post',
      list_id: 'list-1',
      list_name: 'Weekend',
      created_at: '2026-01-01T00:00:00Z',
      order_index: index,
      media_type: article ? 'article' : null,
      entity_label: null,
      path: article ? `/news?rss_item=${id}` : `/post/${id}`,
      is_read: false,
    }
    if (article) page.rss_feed_items[id] = makeRssFeedItem({ id, data: { title: id } })
    else page.posts[id] = { ...basePost, id, title: id }
  }
  return page
}
