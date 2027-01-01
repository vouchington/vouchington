import { getBookmarkMapsForEntityGroups } from '@services/bookmarks/get'
import type { PrivateUser } from '@services/users/types'

type FeedEntities = {
  posts?: Promise<Record<string, { created_by_id?: string | null }>>
  rss_feed_items?: Promise<Record<string, { rss_feed: { id: string } }>>
}

/** Batch all four bookmark groups, using only creator IDs disclosed by the masked post rows. */
export function feedBookmarks(currentUser: PrivateUser, entities: FeedEntities) {
  const maps = Promise.all([entities.posts, entities.rss_feed_items]).then(([posts, items]) => {
    const creators = Object.values(posts ?? {}).flatMap(post =>
      post.created_by_id ? [post.created_by_id] : [],
    )
    const feeds = Object.values(items ?? {}).map(item => item.rss_feed.id)
    return getBookmarkMapsForEntityGroups(currentUser, [
      { entityTypeName: 'user', entities: creators },
      { entityTypeName: 'post', entities: Object.keys(posts ?? {}) },
      { entityTypeName: 'rss_feed_item', entities: Object.keys(items ?? {}) },
      { entityTypeName: 'rss_feed', entities: feeds },
    ])
  })
  return {
    bookmarks: maps.then(([creators, posts, items]) => {
      const bookmarks = { ...creators, ...posts, ...items }
      return Object.keys(bookmarks).length > 0 ? bookmarks : undefined
    }),
    ...(entities.rss_feed_items && { rss_feed_bookmarks: maps.then(([, , , feeds]) => feeds) }),
  }
}
