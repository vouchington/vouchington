import { seedApplicationQuestions } from '@voucha/test-helpers/seed-application-questions'
import { shareRssFeedItemWithFollowers } from '../../services/follower-distributions/index.mts'
import { clearTopicMarkers, createTestUser } from './statement-actor.mts'
import { setPinnedPosts } from '../../services/communities/index.mts'
import type { PrivateUser } from '../../services/users/types.mts'
import {
  createTestRssFeedItemWithUrl,
  createTestTopic,
  followRssFeed,
  followTopic,
  followUser,
  insertTestCommunityListItem,
  insertTestCommunityPostReview,
  insertTestPost,
  insertTestRssFeed,
  insertTestUrlDirect,
  insertTestUrlHostname,
} from '@voucha/test-helpers'

export async function seedLists(user: PrivateUser, communityId: string) {
  await seedApplicationQuestions(user.id, communityId, [
    { question: 'Why join?', field_type: 'long_text', is_required: false },
  ])
  const topic = await createTestTopic({ user })
  const feedId = await insertTestRssFeed({ topicId: topic.id, title: 'Community news' })
  await clearTopicMarkers(topic.id)
  const news = await createTestRssFeedItemWithUrl(feedId)
  await shareRssFeedItemWithFollowers(user, news.id)
  await followTopic(user, topic)
  await followRssFeed(user, feedId)
  const followed = await createTestUser()
  await followUser(user, followed)

  const post = {
    communityId,
    createdById: user.id,
    title: 'Discussion',
    markdown: 'Community discussion',
  }
  const postId = await insertTestPost({ ...post, slug: `discussion-${communityId}` })
  const pinnedId = await insertTestPost({ ...post, slug: `pinned-${communityId}` })
  await insertTestCommunityPostReview({ communityId, postId })
  await insertTestCommunityPostReview({ communityId, postId: pinnedId })
  await setPinnedPosts(user, communityId, [pinnedId])

  const hostname = `list-${communityId}.example.com`
  const domainId = await insertTestUrlHostname({ hostname })
  const url = await insertTestUrlDirect(user.id, `https://${hostname}/article`)
  if (!url) throw new Error('Missing community list URL')
  for (const [itemType, entityId] of [
    ['post', postId],
    ['topic', topic.id],
    ['rss_feed', feedId],
    ['url', url.id],
    ['url_hostname', domainId],
  ] as const) {
    await insertTestCommunityListItem({ communityId, itemType, entityId, addedById: user.id })
  }
  return followed.id
}
