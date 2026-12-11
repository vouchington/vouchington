import { POSTING_COOLDOWN } from '@modules/on-error/error-codes'
import { persistExperience } from '@services/experiences/persist'
import { rateLimitConfig } from '@services/user-rate-limits/config'
import {
  createTestUser,
  createTestUserWithAge,
  getPostExperienceTopicIds,
  insertTestCard,
  insertTestHousehold,
  insertTestHouseholdMembership,
  insertTestPost,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { retryPostWriteForTest } from '@voucha/test-helpers/post-write-retry'
import { insertTestPostDataTopics } from '@voucha/test-helpers/publication-test-queries'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPost as createPostOnce } from '../create.mts'
import { deletePost } from '../delete.mts'
import { updatePost } from '../update.mts'
import type { CreatePostInput } from '../types.mts'

function createPost(...args: Parameters<typeof createPostOnce>) {
  return retryPostWriteForTest(() => createPostOnce(...args))
}

function experienceInput(topicIds: string[]): CreatePostInput {
  return {
    post_type: 'experience',
    title: 'Approved for a credit card',
    experience_template_key: 'credit_card',
    structured_data: {
      currency: 'usd',
      topic_ids: topicIds,
      result: 'approved',
      credit_score_range: '740-799',
      attempt: 'apply',
      application_date: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10),
    },
  }
}

describe('experience posting cooldown', () => {
  let restoreConfig: (() => void) | undefined
  afterEach(() => {
    vi.restoreAllMocks()
    restoreConfig?.()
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

  it('keys household reports by subject without exposing another author’s activity', async () => {
    restoreConfig = overrideDynamicConfigFieldsForTest(rateLimitConfig, {
      post_type_cooldowns_enabled: true,
      experience_follow_up_tier0_gap_seconds: 120,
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
    const householdInput = {
      ...input,
      subject_individual_id: member.individual_id!,
    }
    const memberReport = await createPost(owner, WEB_PROVENANCE, householdInput)
    const followUp = { ...householdInput, follow_up_to_post_id: memberReport.id }
    await expect(createPost(owner, WEB_PROVENANCE, followUp)).rejects.toMatchObject({
      code: POSTING_COOLDOWN,
      retryAfterSeconds: expect.toSatisfy((seconds: number) => seconds > 0 && seconds <= 120),
    })
    await deletePost(owner, memberReport)
    await expect(createPost(owner, WEB_PROVENANCE, householdInput)).rejects.toMatchObject({
      code: POSTING_COOLDOWN,
    })
    await expect(createPost(member, WEB_PROVENANCE, input)).resolves.toMatchObject({
      post_type: 'experience',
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
      const createdAt = new Date(Date.now() - 300_000)
      const anchor = await insertTestPost({
        title: 'Earlier experience',
        slug: `earlier-experience-${author.id}`,
        markdown: '',
        createdById: author.id,
        postType: 'experience',
        createdAt,
      })
      await Promise.all([
        persistExperience(
          anchor,
          input.experience_template_key,
          input.structured_data,
          { individualId, membershipId: null },
          {},
        ),
        insertTestPostDataTopics(anchor, [topic], createdAt),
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
      const shortRetry = expect.toSatisfy((seconds: number) => seconds > 0 && seconds <= 120)
      const expected =
        recentAuthor === 'author'
          ? {
              status: 'rejected',
              reason: {
                code: POSTING_COOLDOWN,
                retryAfterSeconds: shortRetry,
              },
            }
          : { status: 'fulfilled', value: { post_type: 'experience' } }
      await expect(Promise.allSettled([followUp])).resolves.toMatchObject([expected])
    },
  )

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
    const prior = await createPost(owner, WEB_PROVENANCE, {
      ...experienceInput([busy]),
      subject_individual_id: individualId,
    })
    await deletePost(owner, prior)
    const { experience_template_key, structured_data } = experienceInput([original, busy])
    await expect(
      updatePost(owner, post, { experience_template_key, structured_data }),
    ).rejects.toMatchObject({
      status: 429,
      code: POSTING_COOLDOWN,
    })
    expect(await getPostExperienceTopicIds(post.id)).toEqual([original])
  })
})
