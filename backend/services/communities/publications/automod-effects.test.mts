import { listNotifications } from '@services/notifications/list'
import { randomBytes, randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { getModerationSystemUserId } from '@services/users/system-users'
import {
  beginTransaction,
  createTestUser,
  getCommunityPostReviewAutomodState,
  getCommunityPostReviewStatus,
  insertTestCommunityAgentPrompt,
  insertTestCommunity,
  insertTestCommunityPostReview,
  insertTestPost,
  setPostLLMModerationContentSha256,
  updateTestCommunityPostReviewState,
} from '@voucha/test-helpers'
import { setTestCommunityPostReviewPlatformOverride } from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-waiting'
import {
  countTestWithdrawalModeratorActions,
  readTestCommunityPostReviewHistory,
} from '@voucha/test-helpers/entities/community-automod-effects'
import { holdPostForAutomodFlag, unpublishPostForAutomodFlag } from './agent-moderate.mts'

async function publishedPost() {
  const author = await createTestUser()
  const community = await insertTestCommunity({ createdById: author.id })
  const postId = await insertTestPost({
    createdById: author.id,
    slug: `automod-effects-${randomUUID()}`,
    title: `Automod effects ${randomUUID()}`,
    markdown: 'A post under community rules.',
    communityId: community.id,
  })
  await insertTestCommunityPostReview({
    communityId: community.id,
    postId,
    submittedById: author.id,
  })
  const contentSha256 = randomBytes(32)
  await setPostLLMModerationContentSha256(postId, contentSha256)
  const communityId = community.id
  const rule = await insertTestCommunityAgentPrompt({ communityId, createdById: author.id })
  return { author, communityId, postId, contentSha256, ruleId: rule.id, ruleText: rule.prompt }
}

describe('stale moderation verdicts', () => {
  it.each([
    ['hold', false],
    ['unpublish', 'already-removed'],
  ] as const)(
    'preserves the review and publication for a stale %s verdict',
    async (action, expected) => {
      const post = await publishedPost()
      const review = await getCommunityPostReviewAutomodState(post.postId)
      const status = await getCommunityPostReviewStatus(post.communityId, post.postId)
      await setPostLLMModerationContentSha256(post.postId, randomBytes(32))

      await using query = await beginTransaction()
      const result =
        action === 'hold'
          ? await holdPostForAutomodFlag(query, {
              ...post,
              moderationSystemUserId: await getModerationSystemUserId(),
            })
          : await unpublishPostForAutomodFlag(query, {
              ...post,
              moderationSystemUserId: await getModerationSystemUserId(),
            })
      expect(result).toBe(expected)
      await query.commit()

      expect(await getCommunityPostReviewAutomodState(post.postId)).toEqual(review)
      expect(await getCommunityPostReviewStatus(post.communityId, post.postId)).toEqual(status)
      expect(await readTestCommunityPostReviewHistory(post.postId)).toEqual([])
      expect(await countTestWithdrawalModeratorActions(post.postId)).toBe(0)
    },
  )
})

describe('holdPostForAutomodFlag', () => {
  async function hold(post: Awaited<ReturnType<typeof publishedPost>>) {
    const moderationSystemUserId = await getModerationSystemUserId()
    await using query = await beginTransaction()
    const held = await holdPostForAutomodFlag(query, { ...post, moderationSystemUserId })
    await query.commit()
    return { held, moderationSystemUserId }
  }

  it('returns a published post to the approval queue and records the action and rule', async () => {
    const post = await publishedPost()

    const { held, moderationSystemUserId } = await hold(post)

    expect(held).toBe(true)
    expect(await getCommunityPostReviewStatus(post.communityId, post.postId)).toMatchObject({
      approved_at: null,
      unpublished_at: null,
    })
    const state = await getCommunityPostReviewAutomodState(post.postId)
    expect(state?.automod_action).toBe('hold')
    expect(state?.automod_community_agent_prompt_id).toBe(post.ruleId)
    expect(state?.automod_flagged_content_sha256?.equals(post.contentSha256)).toBe(true)
    expect(await readTestCommunityPostReviewHistory(post.postId)).toEqual([
      { action: 'hold', actor_user_id: moderationSystemUserId, is_platform_override: false },
    ])
    expect(await countTestWithdrawalModeratorActions(post.postId, 'hold')).toBe(1)
    expect((await listNotifications(post.author.id)).results).toHaveLength(0)
  })

  it('leaves a post that is already waiting where it is', async () => {
    const post = await publishedPost()
    await hold(post)

    await expect(hold(post)).resolves.toMatchObject({ held: false })

    expect(await readTestCommunityPostReviewHistory(post.postId)).toHaveLength(1)
    expect(await countTestWithdrawalModeratorActions(post.postId, 'hold')).toBe(1)
  })

  it('never holds content a moderator approved after a hold, until the content changes', async () => {
    const post = await publishedPost()
    await hold(post)
    await updateTestCommunityPostReviewState({
      communityId: post.communityId,
      postId: post.postId,
      approvedAt: new Date(),
      reviewedContentSha256: post.contentSha256,
    })

    await expect(hold(post)).resolves.toMatchObject({ held: false })
    expect(await getCommunityPostReviewStatus(post.communityId, post.postId)).toMatchObject({
      approved_at: expect.any(Date),
    })

    const contentSha256 = randomBytes(32)
    await setPostLLMModerationContentSha256(post.postId, contentSha256)
    await expect(hold({ ...post, contentSha256 })).resolves.toMatchObject({ held: true })
  })

  it('writes nothing when the transaction that owns it rolls back', async () => {
    const post = await publishedPost()
    const moderationSystemUserId = await getModerationSystemUserId()
    {
      await using query = await beginTransaction()
      await expect(
        holdPostForAutomodFlag(query, { ...post, moderationSystemUserId }),
      ).resolves.toBe(true)
      await query.rollback()
    }

    expect(await getCommunityPostReviewStatus(post.communityId, post.postId)).toMatchObject({
      approved_at: expect.any(Date),
    })
    expect((await getCommunityPostReviewAutomodState(post.postId))?.automod_action).toBeNull()
    expect(await readTestCommunityPostReviewHistory(post.postId)).toEqual([])
  })

  it.each([
    ['unpublished', { unpublishedAt: new Date() }],
    ['rejected', { approvedAt: null, rejectedAt: new Date() }],
    ['not yet approved', { approvedAt: null }],
  ])('leaves a post that is %s alone', async (_label, change) => {
    const post = await publishedPost()
    await updateTestCommunityPostReviewState({
      communityId: post.communityId,
      postId: post.postId,
      ...change,
    })

    await expect(hold(post)).resolves.toMatchObject({ held: false })

    expect((await getCommunityPostReviewAutomodState(post.postId))?.automod_action).toBeNull()
  })

  it('leaves a post under platform override alone', async () => {
    const post = await publishedPost()
    await setTestCommunityPostReviewPlatformOverride(post.postId, post.author.id)

    await expect(hold(post)).resolves.toMatchObject({ held: false })

    expect((await getCommunityPostReviewAutomodState(post.postId))?.automod_action).toBeNull()
  })
})

describe('unpublishPostForAutomodFlag', () => {
  async function unpublish(post: Awaited<ReturnType<typeof publishedPost>>) {
    const moderationSystemUserId = await getModerationSystemUserId()
    await using query = await beginTransaction()
    const result = await unpublishPostForAutomodFlag(query, { ...post, moderationSystemUserId })
    await query.commit()
    return { result, moderationSystemUserId }
  }

  it('unpublishes as the moderation system user and records the flag with the unpublish', async () => {
    const post = await publishedPost()

    const { result, moderationSystemUserId } = await unpublish(post)

    expect(result).toBe('removed')
    expect((await listNotifications(post.author.id)).results).toHaveLength(1)
    expect(await getCommunityPostReviewStatus(post.communityId, post.postId)).toMatchObject({
      unpublished_at: expect.any(Date),
      unpublished_by_id: moderationSystemUserId,
    })
    const state = await getCommunityPostReviewAutomodState(post.postId)
    expect(state?.automod_action).toBe('unpublish')
    expect(state?.automod_community_agent_prompt_id).toBe(post.ruleId)
    expect(state?.automod_flagged_content_sha256?.equals(post.contentSha256)).toBe(true)
    expect(await readTestCommunityPostReviewHistory(post.postId)).toEqual([
      { action: 'unpublish', actor_user_id: moderationSystemUserId, is_platform_override: false },
    ])
    expect(await countTestWithdrawalModeratorActions(post.postId)).toBe(1)
  })

  it('reports an already unpublished post without a second history row or audit action', async () => {
    const post = await publishedPost()
    await unpublish(post)

    const { result } = await unpublish(post)

    expect(result).toBe('already-removed')
    expect(await readTestCommunityPostReviewHistory(post.postId)).toHaveLength(1)
    expect(await countTestWithdrawalModeratorActions(post.postId)).toBe(1)
  })

  it('writes nothing when the transaction that owns it rolls back', async () => {
    const post = await publishedPost()
    const moderationSystemUserId = await getModerationSystemUserId()
    {
      await using query = await beginTransaction()
      await expect(
        unpublishPostForAutomodFlag(query, { ...post, moderationSystemUserId }),
      ).resolves.toBe('removed')
      expect((await listNotifications(post.author.id)).results).toHaveLength(0)
      await query.rollback()
    }

    expect((await listNotifications(post.author.id)).results).toHaveLength(0)
    expect(await getCommunityPostReviewStatus(post.communityId, post.postId)).toMatchObject({
      unpublished_at: null,
    })
    expect((await getCommunityPostReviewAutomodState(post.postId))?.automod_action).toBeNull()
    expect(await readTestCommunityPostReviewHistory(post.postId)).toEqual([])
    expect(await countTestWithdrawalModeratorActions(post.postId)).toBe(0)
  })

  it('never unpublishes text a person approved, until the content changes', async () => {
    const post = await publishedPost()
    await updateTestCommunityPostReviewState({
      communityId: post.communityId,
      postId: post.postId,
      reviewedContentSha256: post.contentSha256,
    })

    await expect(unpublish(post)).resolves.not.toMatchObject({ result: 'removed' })
    expect((await getCommunityPostReviewAutomodState(post.postId))?.automod_action).toBeNull()

    const contentSha256 = randomBytes(32)
    await setPostLLMModerationContentSha256(post.postId, contentSha256)
    await expect(unpublish({ ...post, contentSha256 })).resolves.toMatchObject({
      result: 'removed',
    })
  })

  it('never unpublishes a post under platform override, and records no flag', async () => {
    const post = await publishedPost()
    await setTestCommunityPostReviewPlatformOverride(post.postId, post.author.id)

    const { result } = await unpublish(post)

    expect(result).not.toBe('removed')
    expect(await getCommunityPostReviewStatus(post.communityId, post.postId)).toMatchObject({
      unpublished_at: null,
    })
    expect((await getCommunityPostReviewAutomodState(post.postId))?.automod_action).toBeNull()
    expect(await readTestCommunityPostReviewHistory(post.postId)).toEqual([])
  })

  it('does not unpublish a rejected post', async () => {
    const post = await publishedPost()
    await updateTestCommunityPostReviewState({
      communityId: post.communityId,
      postId: post.postId,
      approvedAt: null,
      rejectedAt: new Date(),
    })

    const { result } = await unpublish(post)

    expect(result).not.toBe('removed')
    expect(await getCommunityPostReviewStatus(post.communityId, post.postId)).toMatchObject({
      unpublished_at: null,
    })
    expect((await getCommunityPostReviewAutomodState(post.postId))?.automod_action).toBeNull()
  })
})
