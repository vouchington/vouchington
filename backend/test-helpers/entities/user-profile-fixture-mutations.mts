import { write } from '@data-stores/psql'
import { upsertTestRecentlyViewed } from './recently-viewed.mts'

export async function setTestPostCategoryUpvote(postId: string, topicId: string): Promise<void> {
  await write(
    `/* setTestPostCategoryUpvote */
     UPDATE relation__post__category__topic SET votes_score_up = 1, votes_count_up = 1
     WHERE subject_id = $1 AND object_id = $2`,
    [postId, topicId],
  )
}

export async function insertRecentlyViewedTopic(userId: string, topicId: string): Promise<void> {
  await upsertTestRecentlyViewed('topic', topicId, null, userId)
}

export async function insertUserSavedRssFeedItem(
  userId: string,
  rssFeedItemId: string,
): Promise<void> {
  await write(
    `/* insertUserSavedRssFeedItem */ INSERT INTO relation__user__save__rss_feed_item (subject_id, object_id)
    VALUES ($1, $2)
    ON CONFLICT DO NOTHING`,
    [userId, rssFeedItemId],
  )
}

export async function insertUserHiddenRssFeedItem(
  userId: string,
  rssFeedItemId: string,
): Promise<void> {
  await write(
    `/* insertUserHiddenRssFeedItem */ INSERT INTO relation__user__hide__rss_feed_item (subject_id, object_id)
    VALUES ($1, $2)
    ON CONFLICT DO NOTHING`,
    [userId, rssFeedItemId],
  )
}

export async function insertRecentlyViewedRssFeedItem(
  userId: string,
  rssFeedItemId: string,
): Promise<void> {
  await upsertTestRecentlyViewed('rss_feed_item', rssFeedItemId, null, userId)
}
