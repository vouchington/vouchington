import { insertTestList, insertTestListRssFeedItem } from '@voucha/test-helpers/entities/lists'
import { createImportBatch } from '../../services/admin-imports/create-batch.mts'
import { createRssFeedImport } from '../../services/user-import-export/rss-feed-import-records.mts'
import type { PrivateUser } from '../../services/users/types.mts'
import {
  createTestMembership,
  insertEntityRelation,
  insertTestReferralProgram,
  insertTestUserReferralProgramLink,
  createTestUrlWithHostname,
  followUser,
  createTestRssFeedItemWithUrl,
  createTestTopic,
  createTestUser,
  insertTestCrawl,
  insertTestPost,
  insertTestRssFeed,
  insertTestRssFeedCrawl,
  insertTestUrl,
  insertTestUrlHostname,
} from '@voucha/test-helpers'
import { insertTestHousehold } from '@voucha/test-helpers/entities/households'
import { insertTestImage } from '@voucha/test-helpers/entities/images-insert'
import { createTestManualPostNotification } from '@voucha/test-helpers/notifications-manual-fixtures'

export async function memberPaths(user: PrivateUser): Promise<Record<string, string>> {
  await createTestMembership({ user_id: user.id, plan: 'pro' })
  const author = await createTestUser()
  const postId = await insertTestPost({
    title: 'Member discussion',
    slug: `member-${author.id}`,
    createdById: author.id,
    markdown: 'Discussion notes',
  })
  await followUser(user, author)
  const referralProgramId = await insertTestReferralProgram({ createdById: author.id })
  await insertTestUserReferralProgramLink({
    userId: author.id,
    referralProgramId,
    urlId: await createTestUrlWithHostname(),
  })
  const list = await insertTestList({ ownerUserId: user.id, name: 'Reading' })
  await insertEntityRelation('relation__user__save__post', user.id, postId)
  const notificationId = await createTestManualPostNotification({
    userId: user.id,
    sentByUserId: author.id,
    postId,
  })
  const household = await insertTestHousehold(user.id)
  const imageId = await insertTestImage(user.id)
  const topic = await createTestTopic({ user: author })
  const feedId = await insertTestRssFeed({
    title: `Member podcast ${user.id}`,
    topicId: topic.id,
    feedType: 'podcast',
  })
  const item = await createTestRssFeedItemWithUrl(feedId)
  await insertTestListRssFeedItem({ listId: list.id, rssFeedItemId: item.id })
  const feedCrawlId = await insertTestRssFeedCrawl({ rssFeedId: feedId, responseCode: 200 })
  const hostname = `member-${user.id}.example.com`
  const hostnameId = await insertTestUrlHostname({ hostname })
  const urlId = await insertTestUrl({ hostnameId, url: `https://${hostname}/article` })
  await insertEntityRelation('relation__user__save__rss_feed_item', user.id, item.id)
  await insertEntityRelation('relation__user__save__url', user.id, urlId)
  await insertEntityRelation('relation__user__block__url_hostname', user.id, hostnameId)
  const { id: crawlId } = await insertTestCrawl({
    urlId,
    statusCode: 200,
    markdown: 'Article text',
  })
  const feedUrl = `https://${hostname}/rss.xml`
  const { batch } = await createImportBatch(user, 'rss_feed', [{ url: feedUrl }], {
    source: 'test',
  })
  const submitted = await createRssFeedImport(
    user.id,
    { createdVia: 'system', oauthClientId: null },
    [feedUrl],
    false,
  )

  return {
    '/api/v1/referral-links': `/api/v1/referral-links?user_id=${author.id}`,
    '/api/v1/availability': `/api/v1/availability?kind=topic-slug&value=${topic.slug}`,
    '/api/v1/feeds/posts/:feed_type': '/api/v1/feeds/posts/follow_users',
    '/api/v1/feeds/referral_links/:feed_type': '/api/v1/feeds/referral_links/follow_users',
    '/api/v1/feeds/rss_feed_items/:feed_type': '/api/v1/feeds/rss_feed_items/follow_rss_feeds',
    '/api/v1/bookmarks/:entityType/:entityId': `/api/v1/bookmarks/post/${postId}`,
    '/api/v1/lists/contains': `/api/v1/lists/contains?item_type=rss_feed_item&entity_id=${item.id}`,
    '/api/v1/users/:id/vouch-context': `/api/v1/users/${author.id}/vouch-context`,
    '/api/v1/my/notifications/:id/redirect-target': `/api/v1/my/notifications/${notificationId}/redirect-target`,
    '/api/v1/households/:id': `/api/v1/households/${household.id}`,
    '/api/v1/households/:id/invitations': `/api/v1/households/${household.id}/invitations`,
    '/api/v1/households/:id/memberships': `/api/v1/households/${household.id}/memberships`,
    '/api/v1/images/:id/upload-state': `/api/v1/images/${imageId}/upload-state`,
    '/api/v1/imports/:batchId': `/api/v1/imports/${batch.id}`,
    '/api/v1/my/import/rss-feeds/:importId': `/api/v1/my/import/rss-feeds/${submitted.import.id}`,
    '/api/v1/podcast-episodes/:id/playback-position': `/api/v1/podcast-episodes/${item.id}/playback-position`,
    '/api/v1/posts/:id/votes': `/api/v1/posts/${postId}/votes`,
    '/api/v1/posts/:idOrSlug/follow-context': `/api/v1/posts/${postId}/follow-context`,
    '/api/v1/rss-feed-items/:id/follow-context': `/api/v1/rss-feed-items/${item.id}/follow-context`,
    '/api/v1/rss-feed-items/:id/votes': `/api/v1/rss-feed-items/${item.id}/votes`,
    '/api/v1/rss-feeds/:id/crawls': `/api/v1/rss-feeds/${feedId}/crawls`,
    '/api/v1/rss-feeds/:id/crawls/:crawlId': `/api/v1/rss-feeds/${feedId}/crawls/${feedCrawlId}`,
    '/api/v1/url-summaries': `/api/v1/url-summaries?ids=${urlId}`,
    '/api/v1/urls': `/api/v1/urls?hostnameId=${hostnameId}`,
    '/api/v1/urls/:id': `/api/v1/urls/${urlId}`,
    '/api/v1/urls/:id/crawls': `/api/v1/urls/${urlId}/crawls`,
    '/api/v1/urls/:id/crawls/:crawlId': `/api/v1/urls/${urlId}/crawls/${crawlId}`,
  }
}
