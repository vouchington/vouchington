import { describe, expect, it, onTestFinished, vi } from 'vitest'
import {
  blockUser,
  createTestPost,
  createTestUser,
  followUser,
  createOpenAIModerationResponse,
  getPostShareRecipientIdsForTest,
} from '@voucha/test-helpers'
import * as provider from '@modules/openai-utils/moderate'
import { listNotifications } from '@services/notifications/list'
import { sharePostWithFollowers, sendPostToFollowers } from '../create.mts'
import { deleteShare } from '../delete.mts'
import { processFollowerDistributionChunk } from '../process.mts'

describe('follower notes', () => {
  it('holds delivery for moderation, excludes a later block and lets only the sender remove the share', async () => {
    const [sender, creator, recipient, blocked] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    await Promise.all([followUser(recipient, sender), followUser(blocked, sender)])
    const post = await createTestPost({ user: creator, privacy: 'public' })
    const target = { sharedByUserId: sender.id, postId: post.id }
    const gate = Promise.withResolvers<ReturnType<typeof createOpenAIModerationResponse>>()
    const started = Promise.withResolvers<void>()
    const check = vi.spyOn(provider, 'requestOpenAIModeration').mockImplementationOnce(() => {
      started.resolve()
      return gate.promise
    })
    onTestFinished(() => check.mockRestore())
    const request = sharePostWithFollowers(sender, post.id, 'Read this')
    await started.promise
    expect(await getPostShareRecipientIdsForTest(target)).toEqual([])
    gate.resolve(createOpenAIModerationResponse())
    const { distribution_id } = await request
    await blockUser(blocked, sender)
    await processFollowerDistributionChunk(distribution_id)
    expect(await getPostShareRecipientIdsForTest(target)).toEqual([recipient.id])
    await expect(deleteShare(recipient.id, distribution_id)).rejects.toMatchObject({ status: 404 })
    await deleteShare(sender.id, distribution_id)
    await expect(sharePostWithFollowers(sender, post.id)).rejects.toMatchObject({ status: 429 })
  })

  it('rejects a flagged send and only delivers the approved retry with its note', async () => {
    const [sender, creator, recipient] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    await followUser(recipient, sender)
    const post = await createTestPost({ user: creator, privacy: 'public' })
    const check = vi
      .spyOn(provider, 'requestOpenAIModeration')
      .mockResolvedValueOnce(createOpenAIModerationResponse(true, { hate: true }))
      .mockResolvedValueOnce(createOpenAIModerationResponse())
    onTestFinished(() => check.mockRestore())
    const options = { audience: 'selected_followers' as const, recipient_user_ids: [recipient.id] }
    await expect(
      sendPostToFollowers(sender, post.id, { ...options, note: 'Rejected' }),
    ).rejects.toMatchObject({ code: 'MODERATION_VIOLATION' })
    const { distribution_id } = await sendPostToFollowers(sender, post.id, {
      ...options,
      note: 'Try this',
    })
    await processFollowerDistributionChunk(distribution_id)
    const page = await listNotifications(recipient.id)
    expect(Object.values(page.public_texts)).toContain('Try this')
  })
})
