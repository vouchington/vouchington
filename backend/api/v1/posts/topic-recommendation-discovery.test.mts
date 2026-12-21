import { describe, expect, it } from 'vitest'
import {
  createTestTopic,
  createTestUser,
  followTopic,
  followUser,
  insertScoredPostTopicCategoryRelation,
  insertTestPost,
} from '@voucha/test-helpers'
import { insertTestCommunity } from '@voucha/test-helpers/entities/communities'
import { insertTestCommunityPostReview } from '@voucha/test-helpers/entities/community-post-reviews'
import { getPostFeedIds } from '@services/feeds'
import { getPostIds } from '@services/posts'
import { searchPostsVertical } from '@services/search/omnisearch-content-verticals'

describe('topic suggestion discovery', () => {
  it('keeps public suggestions in the dedicated list but out of post discovery', async () => {
    const [author, viewer, topic] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestTopic(),
    ])
    const community = await insertTestCommunity({ createdById: author.id })
    const word = `suggestion${crypto.randomUUID().slice(0, 8)}`
    const insert = async (postType: 'discussion' | 'topic_recommendation') => {
      const id = await insertTestPost({
        title: word,
        markdown: word,
        slug: `${word}-${postType}`,
        createdById: author.id,
        communityId: community.id,
        postType,
      })
      await Promise.all([
        insertTestCommunityPostReview({ communityId: community.id, postId: id }),
        insertScoredPostTopicCategoryRelation(id, topic.id, author.id),
      ])
      return id
    }
    const [discussion, suggestion] = await Promise.all([
      insert('discussion'),
      insert('topic_recommendation'),
    ])
    for (const currentUser of [undefined, viewer]) {
      const dedicated = await getPostIds(currentUser, {
        user_id: author.id,
        post_types: ['topic_recommendation'],
      })
      expect(dedicated.results.map(row => row.id)).toEqual([suggestion])
      const newest = await getPostIds(currentUser, { sort: 'new' })
      expect(newest.results.map(row => row.post_type)).not.toContain('topic_recommendation')
      for (const options of [
        { user_id: author.id },
        { community_id: community.id },
        { universal_topic_ids: [topic.id] },
        { text_search_query: word },
      ]) {
        const page = await getPostIds(currentUser, options)
        const ids = page.results.map(row => row.id)
        expect(ids).toEqual([discussion])
      }
      const global = await searchPostsVertical({ currentUser, textSearchQuery: word })
      expect(global.results.map(row => row.id)).toEqual([discussion])
    }
  })

  it('excludes suggestions from every signed-in feed even with mixed types', async () => {
    const [author, viewer, topic] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestTopic(),
    ])
    await Promise.all([followUser(viewer, author), followTopic(viewer, topic)])
    const insert = async (postType: 'discussion' | 'topic_recommendation') => {
      const id = await insertTestPost({
        title: postType,
        markdown: postType,
        slug: crypto.randomUUID(),
        createdById: author.id,
        postType,
      })
      await insertScoredPostTopicCategoryRelation(id, topic.id, author.id)
      return id
    }
    const [discussion] = await Promise.all([insert('discussion'), insert('topic_recommendation')])
    const following = await getPostIds(viewer, { sort: 'following_new', user_id: author.id })
    expect(following.results.map(row => row.id)).toEqual([discussion])
    for (const feed_type of ['follow_users', 'follow_topics', 'any', 'all'] as const) {
      const feed = await getPostFeedIds(viewer, { feed_type })
      const mixed = await getPostFeedIds(viewer, {
        feed_type,
        post_types: ['discussion', 'topic_recommendation'],
      })
      const mixedIds = mixed.results.map(row => row.id)
      const feedIds = feed.results.map(row => row.id)
      expect(mixedIds).toEqual([discussion])
      expect(feedIds).toEqual([discussion])
    }
  })
})
