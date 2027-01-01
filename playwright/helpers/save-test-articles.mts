import type { PrivateUser } from '../../backend/services/users/types.mts'
import { bookmarkEntity } from '../../backend/services/bookmarks/upsert.mts'

/**
 * Save articles so `/my/news-items/saved` lists them in the given order. That list carries no article
 * text, so its modal requests each article, unlike the modal of `/news`.
 */
export async function saveTestArticles(user: PrivateUser, itemIds: string[]): Promise<void> {
  // The list shows the last save first.
  for (const id of itemIds.toReversed()) {
    // oxlint-disable-next-line no-await-in-loop -- the order of the saves is the order of the list
    await bookmarkEntity(user, 'rss_feed_item', { id }, 'save') // no-mistakes-disable-line query-reached-per-item: a batch saves every article at one time, which leaves their order in the list undefined; specs save three.
  }
}
