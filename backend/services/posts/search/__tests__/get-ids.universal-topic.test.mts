import { describe, expect, it } from 'vitest'
import {
  createRandomString,
  createTestPost,
  createTestTopic,
  createTestUser,
  createTopHashtagAliasForTest,
  createTopHashtagPostSourceForTest,
  insertScoredPostTopicCategoryRelation,
  insertTestReview,
} from '@voucha/test-helpers'
import { insertTestExperience } from '@voucha/test-helpers/entities/experiences'
import { createActivePostTopicAliasRelationForTest } from '@voucha/test-helpers/entities/top-hashtags'
import { getPostIds } from '../get-ids.mts'

describe('single universal-topic post search', () => {
  it('requires every topic term and any separate alias term', async () => {
    const user = await createTestUser()
    const firstTopic = await createTestTopic({ user })
    const secondTopic = await createTestTopic({ user })
    const partial = await createTestPost({ user })
    const direct = await createTestPost({ user })
    const aliases = await createTestPost({ user })
    await insertScoredPostTopicCategoryRelation(partial.id, firstTopic.id, user.id)
    await insertScoredPostTopicCategoryRelation(direct.id, firstTopic.id, user.id)
    await insertScoredPostTopicCategoryRelation(direct.id, secondTopic.id, user.id)
    const firstAlias = await createTopHashtagAliasForTest(
      firstTopic.id,
      `and-first-${createRandomString(10)}`,
    )
    const secondAlias = await createTopHashtagAliasForTest(
      secondTopic.id,
      `and-second-${createRandomString(10)}`,
    )
    await createActivePostTopicAliasRelationForTest({
      postId: aliases.id,
      topicAliasId: firstAlias,
      userId: user.id,
    })
    await createActivePostTopicAliasRelationForTest({
      postId: aliases.id,
      topicAliasId: secondAlias,
      userId: user.id,
    })
    const options = {
      user_id: user.id,
      universal_topic_ids: [firstTopic.id, secondTopic.id],
      sort: 'new' as const,
      time_range: 'all' as const,
      limit: 10,
    }
    const topics = await getPostIds(undefined, options)
    expect(topics.results.map(row => row.id).toSorted()).toEqual([direct.id, aliases.id].toSorted())
    const withAlias = await getPostIds(undefined, {
      ...options,
      hashtag_alias_ids: [firstAlias],
    })
    expect(withAlias.results.map(row => row.id)).toEqual([aliases.id])
  })

  it('returns both topic members on the first newest page', async () => {
    const user = await createTestUser()
    const topic = await createTestTopic({ user })
    const posts = await Promise.all(Array.from({ length: 5 }, () => createTestPost({ user })))
    const orderedIds = posts
      .map(post => post.id)
      .toSorted()
      .toReversed()
    const newestId = orderedIds[0]
    const oldestId = orderedIds[4]
    await insertScoredPostTopicCategoryRelation(newestId, topic.id, user.id)
    await insertScoredPostTopicCategoryRelation(oldestId, topic.id, user.id)
    const first = await getPostIds(undefined, {
      user_id: user.id,
      universal_topic_ids: [topic.id],
      sort: 'new',
      time_range: 'all',
      limit: 2,
    })
    // Both members sit inside the inspected walk; whether the page continues depends on how many
    // other posts the walk could still inspect, so only the members are asserted.
    expect(first.results.map(row => row.id)).toEqual([newestId, oldestId])
  })

  it('returns each of the four membership families once and continues newest pagination', async () => {
    const user = await createTestUser()
    const topic = await createTestTopic({ user })
    const suffix = createRandomString(10)
    const direct = await createTestPost({ user })
    await insertScoredPostTopicCategoryRelation(direct.id, topic.id, user.id)

    const aliasPost = await createTestPost({ user })
    const firstAlias = await createTopHashtagAliasForTest(topic.id, `universal-${suffix}-1`)
    const secondAlias = await createTopHashtagAliasForTest(topic.id, `universal-${suffix}-2`)
    await createTopHashtagPostSourceForTest({
      postId: aliasPost.id,
      topicAliasId: firstAlias,
      userId: user.id,
      authoredToken: `#universal-${suffix}-1`,
    })
    await createActivePostTopicAliasRelationForTest({
      postId: aliasPost.id,
      topicAliasId: secondAlias,
      userId: user.id,
    })

    const reviewId = await insertTestReview({
      userId: user.id,
      topicRatings: [{ topicId: topic.id, rating: 5 }],
    })
    const experienceId = await insertTestExperience({
      title: `Universal topic ${suffix}`,
      slug: `universal-topic-${suffix}`,
      createdById: user.id,
      topicId: topic.id,
    })
    const expected = [direct.id, aliasPost.id, reviewId, experienceId].toSorted().toReversed()
    const options = {
      user_id: user.id,
      universal_topic_ids: [topic.id],
      sort: 'new' as const,
      time_range: 'all' as const,
      limit: 2,
    }

    const first = await getPostIds(undefined, options)
    expect(first.results.map(row => row.id)).toEqual(expected.slice(0, 2))
    expect(first.page_info.has_next_page).toBe(true)
    const second = await getPostIds(undefined, {
      ...options,
      after: first.page_info.end_cursor!,
    })
    expect(second.results.map(row => row.id)).toEqual(expected.slice(2))
  })
})
