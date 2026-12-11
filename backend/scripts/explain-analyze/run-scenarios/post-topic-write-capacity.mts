import assert from 'node:assert/strict'
import { beginTransaction } from '@data-stores/psql'
import {
  POST_CONTENT_LIMITS_MAX_VALUES,
  postContentLimitsConfig,
} from '@services/post-content-limits'
import { applyPostTransactionSideEffects } from '@services/posts/create/transaction-side-effects'
import { validateCreatePostInput } from '@services/posts/create/validation'
import { assertValidPostUpdate } from '@services/posts/update/validation'
import { MAX_MANUAL_TAGS, manualTagLimitConfig } from '@services/tag-limits'
import { getPostByAny } from '@services/posts/get'
import { syncPostExperienceTopicsInTransaction } from '@services/posts/update/experience-relations'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'
import {
  seedCardTopicFixture,
  experienceInput,
  orderedTopics,
  seedPostTopicFixture,
  readPointTopics,
  readRatings,
  seedPointTopics,
} from './post-topic-write-capacity-fixtures.mts'

import { withRolledBackCapture } from './rollback-capture.mts'

const reviewLimit = POST_CONTENT_LIMITS_MAX_VALUES.review_topic_ratings_max_items
const topicLimit = Math.min(
  POST_CONTENT_LIMITS_MAX_VALUES.experience_topic_ids_max_items,
  MAX_MANUAL_TAGS,
)

async function withExperienceLimit(run: () => Promise<void>): Promise<void> {
  await Promise.all([
    postContentLimitsConfig.waitForInitialization(),
    manualTagLimitConfig.waitForInitialization(),
  ])
  const restoreContentLimit = overrideDynamicConfigFieldsForTest(postContentLimitsConfig, {
    experience_topic_ids_max_items: topicLimit,
  })
  const restoreTagLimit = overrideDynamicConfigFieldsForTest(manualTagLimitConfig, {
    just_joined: topicLimit,
    free: topicLimit,
  })
  try {
    await run()
  } finally {
    restoreTagLimit()
    restoreContentLimit()
  }
}

export async function runReviewRatingWriteCapacity(): Promise<void> {
  const scenario = 'post-review-ratings-write-at-cap'
  registerScenarioContract(scenario, {
    allowEmptyResult: true,
    expectations: [
      { kind: 'custom', name: 'reviewRatingWriteBufferBound' },
      { kind: 'maxInputRows', nodeType: 'Function Scan', max: reviewLimit },
    ],
  })
  const ratings = Array.from({ length: reviewLimit }, (_, index) => ({
    topic_id: seedUuid(index, '04'),
    rating: (index % 5) + 1,
  }))
  await using query = await beginTransaction()
  const postId = await seedPostTopicFixture(query, 'review')
  await postContentLimitsConfig.waitForInitialization()
  const restore = overrideDynamicConfigFieldsForTest(postContentLimitsConfig, {
    review_topic_ratings_max_items: reviewLimit,
  })
  try {
    await runAndCapture(
      scenario,
      () =>
        withRolledBackCapture(query, async () => {
          const unrelatedId = seedUuid(1, '05')
          const unrelated = await readRatings(query, unrelatedId)
          assert.ok(unrelated.length > 0)
          await applyPostTransactionSideEffects({
            creator: seedUser,
            options: { query },
            post: { id: postId, title: null },
            postType: 'review',
            updates: { review_topic_ratings: ratings },
          })
          assert.deepEqual(
            await readRatings(query, postId),
            ratings.map((rating, order_index) => ({ ...rating, order_index })),
          )
          assert.deepEqual(await readRatings(query, unrelatedId), unrelated)
        }),
      undefined,
      'createPost:reviewRatings',
      { transaction: query },
    )
  } finally {
    restore()
  }
}

export async function runExperienceTopicInsertCapacity(): Promise<void> {
  const scenario = 'post-experience-topics-insert-at-cap'
  registerScenarioContract(scenario, {
    allowEmptyResult: true,
    expectations: [{ kind: 'maxInputRows', nodeType: 'Function Scan', max: topicLimit }],
  })
  await withExperienceLimit(async () => {
    await using query = await beginTransaction()
    const topicIds = await seedCardTopicFixture(query, topicLimit)
    const postId = await seedPostTopicFixture(query, 'experience')
    await runAndCapture(
      scenario,
      () =>
        withRolledBackCapture(query, async () => {
          const unrelatedId = seedUuid(2, '05')
          const unrelated = await readPointTopics(query, unrelatedId)
          assert.ok(unrelated.length > 0)
          const updates = { post_type: 'experience' as const, ...experienceInput(topicIds) }
          await validateCreatePostInput(seedUser, updates, null, { query })
          await applyPostTransactionSideEffects({
            creator: seedUser,
            options: { query },
            post: { id: postId, title: null },
            postType: 'experience',
            updates,
          })
          assert.deepEqual(await readPointTopics(query, postId), orderedTopics(topicIds))
          assert.deepEqual(await readPointTopics(query, unrelatedId), unrelated)
        }),
      undefined,
      'insertPostExperienceTopics',
      { transaction: query },
    )
  })
}

export async function runExperienceTopicReplaceCapacity(): Promise<void> {
  const scenario = 'post-experience-topics-replace-at-cap'
  registerScenarioContract(scenario, {
    allowEmptyResult: true,
    expectations: [
      { kind: 'maxProcessedRows', relation: 'post_experience_topics', max: 2 * topicLimit },
    ],
    forbidSequentialScans: ['post_experience_topics'],
  })
  const removedCount = Math.floor(topicLimit / 2)
  await withExperienceLimit(async () => {
    await using query = await beginTransaction()
    const topicIds = await seedCardTopicFixture(query, topicLimit + removedCount)
    const postId = await seedPostTopicFixture(query, 'experience')
    const previous = topicIds.slice(0, topicLimit)
    const replacement = topicIds.slice(removedCount).toReversed()
    await seedPointTopics(query, postId, previous)
    const post = await getPostByAny(postId, { query })
    assert.ok(post, 'The replacement fixture needs an experience post')

    await runAndCapture(
      scenario,
      () =>
        withRolledBackCapture(query, async () => {
          const unrelatedId = seedUuid(2, '05')
          const unrelated = await readPointTopics(query, unrelatedId)
          assert.ok(unrelated.length > 0)
          assert.deepEqual(await readPointTopics(query, postId), orderedTopics(previous))
          const changes = experienceInput(replacement)
          await assertValidPostUpdate(seedUser, post, changes, null, false, { query })
          await syncPostExperienceTopicsInTransaction(post, changes, { query })
          assert.deepEqual(await readPointTopics(query, postId), orderedTopics(replacement))
          assert.deepEqual(await readPointTopics(query, unrelatedId), unrelated)
        }),
      undefined,
      'updatePost:syncExperienceTopics',
      { transaction: query },
    )
  })
}
