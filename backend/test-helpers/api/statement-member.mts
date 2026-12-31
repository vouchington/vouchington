import { createTestUser } from './statement-actor.mts'
import { encodeCursor } from '@modules/pagination'
import { topicDiscoveryPaths } from './statement-discovery.mts'
import { seedAccountCollections } from './statement-account.mts'
import { insertTestList, insertTestListRssFeedItem } from '@voucha/test-helpers/entities/lists'
import { createImportBatch } from '../../services/admin-imports/create-batch.mts'
import { createRssFeedImport } from '../../services/user-import-export/rss-feed-import-records.mts'
import type { PrivateUser } from '../../services/users/types.mts'
import {
  createHouseholdSpendingCategory,
  createIndividualCard,
  createIndividualRewardsProgramPointValuation,
  createIndividualRewardsProgramStatus,
} from '../../services/individuals-households/index.mts'
import {
  createTestMembership,
  insertEntityRelation,
  insertSessionReferralAttribution,
  insertTestCard,
  insertTestRewardsProgram,
  insertTestRewardsProgramStatus,
  insertTestSpendingCategory,
  insertTestReferralProgram,
  insertTestUserReferralProgramLink,
  createTestUrlWithHostname,
  followUser,
  followRssFeed,
  insertUnmappedRssFeedItemCategory,
  createTestRssFeedItemWithUrl,
  createTestTopic,
  insertTestCrawl,
  insertTestPost,
  insertPostElectionVote,
  insertRssFeedItemVote,
  insertTestRssFeed,
  insertTestRssFeedCrawl,
  insertTestUrl,
  insertTestUrlHostname,
  upsertHostnameVote,
} from '@voucha/test-helpers'
import {
  insertTestHousehold,
  insertTestHouseholdInvitation,
  insertTestHouseholdMembership,
} from '@voucha/test-helpers/entities/households'
import { insertTestImage } from '@voucha/test-helpers/entities/images-insert'
import { createTestManualPostNotification } from '@voucha/test-helpers/notifications-manual-fixtures'

async function seedFinancialProfile(user: PrivateUser) {
  const creator = { createdById: user.id }
  await createIndividualCard(user, user, await insertTestCard(creator))
  await createIndividualRewardsProgramStatus(
    user,
    user,
    await insertTestRewardsProgramStatus(creator),
  )
  await createIndividualRewardsProgramPointValuation(
    user,
    user,
    await insertTestRewardsProgram(creator),
    {
      value_per_point: { amount: 35_000, currency: 'usd', scale: 6 },
    },
  )
  await createHouseholdSpendingCategory(user, user, await insertTestSpendingCategory(creator), {
    amount: { amount: 100, currency: 'usd' },
  })
}

export async function memberPaths(user: PrivateUser): Promise<Record<string, string>> {
  await createTestMembership({ user_id: user.id, plan: 'pro' })
  await seedFinancialProfile(user)
  const clientsAfter = await seedAccountCollections(user)
  await insertSessionReferralAttribution(
    crypto.randomUUID(),
    user.id,
    `https://example.com/${user.id}`,
  )
  const author = await createTestUser()
  const postId = await insertTestPost({
    title: 'Member discussion',
    slug: `member-${author.id}`,
    createdById: author.id,
    markdown: 'Discussion notes',
  })
  await followUser(user, author)
  const trusted = await insertTestUrlHostname({ hostname: `trusted-${author.id}.example.com` })
  await upsertHostnameVote(trusted, author.id, 1)
  const referralProgramId = await insertTestReferralProgram({ createdById: author.id })
  await insertTestUserReferralProgramLink({
    userId: author.id,
    referralProgramId,
    urlId: await createTestUrlWithHostname(),
  })
  const list = await insertTestList({ ownerUserId: user.id, name: 'Reading' })
  const followed = await insertTestList({
    ownerUserId: author.id,
    name: 'Links',
    visibility: 'public',
  })
  await insertEntityRelation('relation__user__follow__list', user.id, followed.id)
  await insertEntityRelation('relation__user__save__post', user.id, postId)
  const notificationId = await createTestManualPostNotification({
    userId: user.id,
    sentByUserId: author.id,
    postId,
  })
  // The redirect-target budget marks its own notification read before the unread summary.
  await createTestManualPostNotification({ userId: user.id, sentByUserId: author.id, postId })
  const household = await insertTestHousehold(user.id)
  await insertTestHouseholdMembership({
    householdId: household.id,
    individualId: (await createTestUser()).individual_id!,
  })
  await insertTestHouseholdInvitation({
    householdId: household.id,
    invitedById: user.id,
    invitedUserId: author.id,
  })
  const authorHousehold = await insertTestHousehold(author.id)
  await insertTestHouseholdInvitation({
    householdId: authorHousehold.id,
    invitedById: author.id,
    invitedUserId: user.id,
  })
  const imageId = await insertTestImage(user.id)
  const topic = await createTestTopic({ user: author })
  const feedId = await insertTestRssFeed({
    title: `Member podcast ${user.id}`,
    topicId: topic.id,
    feedType: 'podcast',
  })
  const item = await createTestRssFeedItemWithUrl(feedId)
  await insertEntityRelation('relation__post__category__topic', postId, topic.id)
  await followRssFeed(author, feedId)
  const prefix = `category-${user.id}`
  await insertUnmappedRssFeedItemCategory(item.id, `${prefix}b`)
  const categoryAfter = encodeCursor({ score: 1, id: `${prefix}a` })
  await insertPostElectionVote(user.id, postId, 1)
  await insertRssFeedItemVote(user.id, item.id, 1)
  await insertTestListRssFeedItem({ listId: list.id, rssFeedItemId: item.id })
  await insertTestListRssFeedItem({ listId: followed.id, rssFeedItemId: item.id })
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
    ...(await topicDiscoveryPaths(author.id, topic.id)),
    '/api/v1/rss-feed-categories': `/api/v1/rss-feed-categories?limit=1&after=${encodeURIComponent(categoryAfter)}`,
    '/api/v1/rss-feeds/recommended': '/api/v1/rss-feeds/recommended?source=friends',
    '/api/v1/admin/oauth-clients': `/api/v1/admin/oauth-clients?limit=1&after=${encodeURIComponent(clientsAfter)}`,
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
