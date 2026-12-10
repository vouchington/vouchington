import { POSTING_COOLDOWN } from '@modules/on-error/error-codes'
import { rateLimitConfig } from '@services/user-rate-limits/config'
import {
  createTestUser,
  createTestUserWithAge,
  insertTestTopic,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { afterEach, describe, expect, it } from 'vitest'
import { createPost } from '../create.mts'
import { deletePost } from '../delete.mts'
import type { CreatePostInput } from '../types.mts'

const reviewMarkdown =
  'This credit card earned rewards on purchases I already made, and I used it for a year. ' +
  'The annual fee was higher than I expected, but I was able to redeem the points easily. ' +
  'Customer service answered my questions about the statement and resolved a billing issue promptly.'

function insertCooldownTopic(authorId: string, label: string) {
  return insertTestTopic({
    name: `Posting cooldown ${label} ${authorId}`,
    slug: `posting-cooldown-${label}-${authorId}`,
    createdById: authorId,
  })
}

describe('posting cooldown', () => {
  let restoreConfig: (() => void) | undefined
  afterEach(() => restoreConfig?.())

  it.each([
    { accountAgeDays: 2, tier: 1, gapSeconds: 200 },
    { accountAgeDays: 400, tier: 2, gapSeconds: 80 },
  ])(
    'uses the tier $tier discussion gap after deletion',
    async ({ accountAgeDays, gapSeconds }) => {
      const author = await createTestUserWithAge(accountAgeDays * 86_400_000)
      const topicId = await insertCooldownTopic(author.id, 'discussion')
      const input: CreatePostInput = {
        post_type: 'discussion',
        title: 'Discussion for a topic',
        categories: [{ type: 'topic', topic_id: topicId }],
      }
      restoreConfig = overrideDynamicConfigFieldsForTest(rateLimitConfig, {
        post_type_cooldowns_enabled: false,
      })
      const first = await createPost(author, WEB_PROVENANCE, input)
      const second = await createPost(author, WEB_PROVENANCE, input)
      await deletePost(author, first)
      await deletePost(author, second)

      restoreConfig()
      restoreConfig = overrideDynamicConfigFieldsForTest(rateLimitConfig, {
        post_type_cooldowns_enabled: true,
        discussion_tier1_gap_seconds: 200,
        discussion_tier2_gap_seconds: 80,
      })
      await expect(createPost(author, WEB_PROVENANCE, input)).rejects.toMatchObject({
        code: POSTING_COOLDOWN,
        status: 429,
        retryAfterSeconds: expect.toSatisfy(
          (seconds: number) => seconds > gapSeconds - 30 && seconds <= gapSeconds,
        ),
      })
    },
  )

  it('checks every rated topic and retains review cooldowns after deletion', async () => {
    restoreConfig = overrideDynamicConfigFieldsForTest(rateLimitConfig, {
      post_type_cooldowns_enabled: true,
    })
    const author = await createTestUser()
    const firstTopic = await insertCooldownTopic(author.id, 'first-review')
    const secondTopic = await insertCooldownTopic(author.id, 'second-review')
    const input: CreatePostInput = {
      post_type: 'review',
      markdown: reviewMarkdown,
      review_topic_ratings: [{ topic_id: firstTopic, rating: 4 }],
    }
    const post = await createPost(author, WEB_PROVENANCE, input)
    await deletePost(author, post)
    const secondRating = { topic_id: secondTopic, rating: 5 }
    await expect(
      createPost(author, WEB_PROVENANCE, {
        ...input,
        review_topic_ratings: [secondRating, { topic_id: firstTopic, rating: 4 }],
      }),
    ).rejects.toMatchObject({ code: POSTING_COOLDOWN })
    await expect(
      createPost(author, WEB_PROVENANCE, { ...input, review_topic_ratings: [secondRating] }),
    ).resolves.toMatchObject({ post_type: 'review' })
  })

  it('shares the comment cooldown across replies in a thread and uses the root author gap', async () => {
    restoreConfig = overrideDynamicConfigFieldsForTest(rateLimitConfig, {
      post_type_cooldowns_enabled: true,
      comment_tier0_gap_seconds: 1800,
      own_post_comment_tier0_gap_seconds: 60,
    })
    const author = await createTestUser()
    const other = await createTestUser()
    const post = await createPost(author, WEB_PROVENANCE, { title: 'A comment thread' })
    const input: CreatePostInput = {
      post_type: 'comment',
      parent_post_id: post.id,
      markdown: 'A comment in the thread.',
    }
    const otherComment = await createPost(other, WEB_PROVENANCE, input)
    const ownReply = { ...input, parent_post_id: otherComment.id }
    await createPost(author, WEB_PROVENANCE, ownReply)
    await expect(createPost(author, WEB_PROVENANCE, input)).rejects.toMatchObject({
      code: POSTING_COOLDOWN,
      retryAfterSeconds: expect.toSatisfy((seconds: number) => seconds > 0 && seconds <= 60),
    })
    await deletePost(other, otherComment)
    await expect(createPost(other, WEB_PROVENANCE, input)).rejects.toMatchObject({
      code: POSTING_COOLDOWN,
      retryAfterSeconds: expect.toSatisfy((seconds: number) => seconds > 60 && seconds <= 1800),
    })
  })
})
