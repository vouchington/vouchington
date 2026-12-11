import { POSTING_COOLDOWN } from '@modules/on-error/error-codes'
import { rejectPublication } from '@services/communities/publications/moderate'
import { persistExperience } from '@services/experiences/persist'
import { rateLimitConfig } from '@services/user-rate-limits/config'
import {
  createTestUser,
  createTestUserWithAge,
  insertTestCard,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestHousehold,
  insertTestHouseholdMembership,
  insertTestPost,
  insertTestTopic,
  getPostExperienceTopicIds,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { insertTestPostDataTopics } from '@voucha/test-helpers/publication-test-queries'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPost } from '../create.mts'
import { deletePost } from '../delete.mts'
import { getRetainedPostCategories } from '../hashtag-retained-categories.mts'
import { addPostRating } from '../post-ratings.mts'
import { updatePost } from '../update.mts'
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

function experienceInput(topicIds: string[]): CreatePostInput {
  return {
    post_type: 'experience',
    title: 'Approved for a credit card',
    experience_template_key: 'credit_card',
    structured_data: {
      vertical: 'credit_card',
      schema_version: 1,
      currency: 'usd',
      topic_ids: topicIds,
      result: 'approved',
      credit_score_range: '740-799',
      attempt: 'apply',
    },
  }
}

describe('posting cooldown', () => {
  let restoreConfig: (() => void) | undefined
  afterEach(() => {
    vi.restoreAllMocks()
    restoreConfig?.()
  })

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

  it('checks every experience topic for the subject after deletion', async () => {
    restoreConfig = overrideDynamicConfigFieldsForTest(rateLimitConfig, {
      post_type_cooldowns_enabled: true,
    })
    const author = await createTestUserWithAge(2 * 86_400_000)
    const other = await createTestUserWithAge(2 * 86_400_000)
    const firstTopic = await insertTestCard({ createdById: author.id })
    const secondTopic = await insertTestCard({ createdById: author.id })
    const post = await createPost(author, WEB_PROVENANCE, experienceInput([firstTopic]))
    await deletePost(author, post)
    await expect(
      createPost(author, WEB_PROVENANCE, experienceInput([secondTopic, firstTopic])),
    ).rejects.toMatchObject({ code: POSTING_COOLDOWN })
    await expect(
      createPost(other, WEB_PROVENANCE, experienceInput([firstTopic])),
    ).resolves.toMatchObject({ post_type: 'experience' })
    await expect(
      createPost(author, WEB_PROVENANCE, experienceInput([secondTopic])),
    ).resolves.toMatchObject({ post_type: 'experience' })
  })

  it('shares history between household authors posting for the same individual', async () => {
    restoreConfig = overrideDynamicConfigFieldsForTest(rateLimitConfig, {
      post_type_cooldowns_enabled: true,
    })
    const [owner, member] = await Promise.all([createTestUser(), createTestUser()])
    const [household, topic] = await Promise.all([
      insertTestHousehold(owner.id),
      insertTestCard({ createdById: owner.id }),
    ])
    await insertTestHouseholdMembership({
      householdId: household.id,
      individualId: member.individual_id!,
    })
    const input = experienceInput([topic])
    const memberReport = await createPost(owner, WEB_PROVENANCE, {
      ...input,
      subject_individual_id: member.individual_id!,
    })
    await deletePost(owner, memberReport)
    await expect(createPost(member, WEB_PROVENANCE, input)).rejects.toMatchObject({
      code: POSTING_COOLDOWN,
    })
    await expect(createPost(owner, WEB_PROVENANCE, input)).resolves.toMatchObject({
      post_type: 'experience',
    })
  })

  it('uses the shorter series gap only for known topics and returns the longest wait', async () => {
    restoreConfig = overrideDynamicConfigFieldsForTest(rateLimitConfig, {
      post_type_cooldowns_enabled: true,
      experience_tier0_gap_seconds: 900,
      experience_follow_up_tier0_gap_seconds: 120,
    })
    const author = await createTestUser()
    const [firstTopic, newTopic] = await Promise.all([
      insertTestCard({ createdById: author.id }),
      insertTestCard({ createdById: author.id }),
    ])
    const anchor = await createPost(author, WEB_PROVENANCE, experienceInput([firstTopic]))
    const otherSeries = await createPost(author, WEB_PROVENANCE, experienceInput([newTopic]))
    await deletePost(author, otherSeries)
    const followUp = (topics: string[]) => ({
      ...experienceInput(topics),
      follow_up_to_post_id: anchor.id,
    })
    await expect(createPost(author, WEB_PROVENANCE, followUp([firstTopic]))).rejects.toMatchObject({
      code: POSTING_COOLDOWN,
      retryAfterSeconds: expect.toSatisfy((seconds: number) => seconds > 0 && seconds <= 120),
    })
    await expect(
      createPost(author, WEB_PROVENANCE, followUp([firstTopic, newTopic])),
    ).rejects.toMatchObject({
      code: POSTING_COOLDOWN,
      retryAfterSeconds: expect.toSatisfy((seconds: number) => seconds > 120 && seconds <= 900),
    })

    const afterShortGap = Date.now() + 300_000
    vi.spyOn(Date, 'now').mockReturnValue(afterShortGap)
    await expect(createPost(author, WEB_PROVENANCE, followUp([firstTopic]))).resolves.toMatchObject(
      {
        post_type: 'experience',
      },
    )
    await expect(
      createPost(author, WEB_PROVENANCE, followUp([firstTopic, newTopic])),
    ).rejects.toMatchObject({ code: POSTING_COOLDOWN })
  })

  it.each(['author', 'household owner'] as const)(
    'applies the follow-up gap based on whether the latest report came from the %s',
    async recentAuthor => {
      restoreConfig = overrideDynamicConfigFieldsForTest(rateLimitConfig, {
        post_type_cooldowns_enabled: false,
      })
      const [author, owner] = await Promise.all([createTestUser(), createTestUser()])
      const [household, topic] = await Promise.all([
        insertTestHousehold(owner.id),
        insertTestCard({ createdById: author.id }),
      ])
      const individualId = author.individual_id!
      await insertTestHouseholdMembership({ householdId: household.id, individualId })
      const input = experienceInput([topic])
      const anchor = await insertTestPost({
        title: 'Earlier experience',
        slug: `earlier-experience-${author.id}`,
        markdown: '',
        createdById: author.id,
        postType: 'experience',
        createdAt: new Date(Date.now() - 300_000),
      })
      await Promise.all([
        persistExperience(
          anchor,
          input.experience_template_key,
          input.structured_data,
          { individualId, membershipId: null },
          {},
        ),
        insertTestPostDataTopics(anchor, [topic]),
      ])
      const reporter = recentAuthor === 'author' ? author : owner
      const recent = await createPost(reporter, WEB_PROVENANCE, {
        ...input,
        subject_individual_id: individualId,
      })
      expect(recent.id).not.toBe(anchor)
      restoreConfig()
      restoreConfig = overrideDynamicConfigFieldsForTest(rateLimitConfig, {
        post_type_cooldowns_enabled: true,
        experience_tier0_gap_seconds: 900,
        experience_follow_up_tier0_gap_seconds: 120,
      })
      const followUp = createPost(author, WEB_PROVENANCE, {
        ...input,
        follow_up_to_post_id: anchor,
      })
      if (recentAuthor === 'author') {
        await expect(followUp).rejects.toMatchObject({
          code: POSTING_COOLDOWN,
          retryAfterSeconds: expect.toSatisfy((seconds: number) => seconds > 0 && seconds <= 120),
        })
      } else {
        await expect(followUp).resolves.toMatchObject({ post_type: 'experience' })
      }
    },
  )

  it('checks only topics added by a discussion edit and rolls back a blocked addition', async () => {
    restoreConfig = overrideDynamicConfigFieldsForTest(rateLimitConfig, {
      post_type_cooldowns_enabled: false,
    })
    const author = await createTestUser()
    const [retained, removed, busy] = await Promise.all([
      insertCooldownTopic(author.id, 'retained'),
      insertCooldownTopic(author.id, 'removed'),
      insertCooldownTopic(author.id, 'busy'),
    ])
    const tag = (topic_id: string) => ({ type: 'topic' as const, topic_id })
    const post = await createPost(author, WEB_PROVENANCE, {
      title: 'Discussion to edit',
      categories: [tag(retained), tag(removed)],
    })
    const prior = await createPost(author, WEB_PROVENANCE, {
      title: 'Other discussion',
      categories: [tag(retained), tag(busy)],
    })
    await deletePost(author, prior)
    restoreConfig()
    restoreConfig = overrideDynamicConfigFieldsForTest(rateLimitConfig, {
      post_type_cooldowns_enabled: true,
    })
    await expect(
      updatePost(author, post, { categories: [tag(retained), tag(busy)] }),
    ).rejects.toMatchObject({ status: 429, code: POSTING_COOLDOWN })
    expect(await getRetainedPostCategories(post.id)).toEqual(
      expect.arrayContaining([tag(retained), tag(removed)]),
    )
    await updatePost(author, post, { categories: [tag(retained)] })
    expect(await getRetainedPostCategories(post.id)).toEqual([tag(retained)])
  })

  it('checks an experience edit against the persisted household subject', async () => {
    restoreConfig = overrideDynamicConfigFieldsForTest(rateLimitConfig, {
      post_type_cooldowns_enabled: true,
    })
    const [owner, member] = await Promise.all([createTestUser(), createTestUser()])
    const [household, original, busy] = await Promise.all([
      insertTestHousehold(owner.id),
      insertTestCard({ createdById: owner.id }),
      insertTestCard({ createdById: owner.id }),
    ])
    const individualId = member.individual_id!
    await insertTestHouseholdMembership({ householdId: household.id, individualId })
    const post = await createPost(owner, WEB_PROVENANCE, {
      ...experienceInput([original]),
      subject_individual_id: individualId,
    })
    const prior = await createPost(member, WEB_PROVENANCE, experienceInput([busy]))
    await deletePost(member, prior)
    const changes = { structured_data: experienceInput([original, busy]).structured_data }
    await expect(updatePost(owner, post, changes)).rejects.toMatchObject({
      status: 429,
      code: POSTING_COOLDOWN,
    })
    expect(await getPostExperienceTopicIds(post.id)).toEqual([original])
  })

  it('checks the new rating topic when editing a review', async () => {
    restoreConfig = overrideDynamicConfigFieldsForTest(rateLimitConfig, {
      post_type_cooldowns_enabled: true,
    })
    const author = await createTestUser()
    const [first, busy] = await Promise.all([
      insertCooldownTopic(author.id, 'edit-review'),
      insertCooldownTopic(author.id, 'busy-review'),
    ])
    const input = (topic_id: string): CreatePostInput => ({
      post_type: 'review',
      markdown: reviewMarkdown,
      review_topic_ratings: [{ topic_id, rating: 4 }],
    })
    const review = await createPost(author, WEB_PROVENANCE, input(first))
    const prior = await createPost(author, WEB_PROVENANCE, input(busy))
    await deletePost(author, prior)
    await expect(
      addPostRating(author, review, { topic_id: busy, rating: 5, order_index: 1 }),
    ).rejects.toMatchObject({ status: 429, code: POSTING_COOLDOWN })
  })

  it('counts community submissions before and after rejection', async () => {
    restoreConfig = overrideDynamicConfigFieldsForTest(rateLimitConfig, {
      post_type_cooldowns_enabled: true,
    })
    const [owner, author] = await Promise.all([createTestUser(), createTestUser()])
    const [community, topicId] = await Promise.all([
      insertTestCommunity({ createdById: owner.id, post_approval_required_at: new Date() }),
      insertCooldownTopic(author.id, 'community'),
    ])
    await Promise.all([
      insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' }),
      insertTestCommunityMember({ communityId: community.id, userId: author.id, role: 'member' }),
    ])
    const input: CreatePostInput = {
      post_type: 'discussion',
      community_id: community.id,
      title: 'Discussion submitted for approval',
      categories: [{ type: 'topic', topic_id: topicId }],
    }
    const submission = await createPost(author, WEB_PROVENANCE, input)
    await expect(createPost(author, WEB_PROVENANCE, input)).rejects.toMatchObject({
      code: POSTING_COOLDOWN,
    })
    await rejectPublication(owner, community.id, submission.id)
    await expect(createPost(author, WEB_PROVENANCE, input)).rejects.toMatchObject({
      code: POSTING_COOLDOWN,
    })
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
