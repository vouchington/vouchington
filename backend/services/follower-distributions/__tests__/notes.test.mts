import { createRequest } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { userProductLimitsConfig } from '@services/user-product-limits'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import {
  blockUser,
  createTestPost,
  createTestUser,
  followUser,
  createOpenAIModerationResponse,
  getPostShareRecipientIdsForTest,
} from '@voucha/test-helpers'
import { waitForRealGlideEvent } from '@voucha/test-helpers/real-glide-terminal-deadline'
import * as provider from '@modules/openai-utils/moderate'
import { listNotifications } from '@services/notifications/list'
import { sharePostWithFollowers, sendPostToFollowers } from '../create.mts'
import { deleteShare } from '../delete.mts'
import { parseShareNote } from '../send-followers-input.mts'
import { processFollowerDistributionChunk } from '../process.mts'

describe('follower notes', () => {
  it('rejects an array instead of treating it as a share without a note', () => {
    expect(() => parseShareNote([])).toThrow('Invalid request body')
  })

  it('accepts a 2,000-character REST share only after raising the runtime cap', async () => {
    const [sender, creator] = await Promise.all([createTestUser(), createTestUser()])
    const post = await createTestPost({ user: creator, privacy: 'public' })
    const request = createRequest()
    await request.authenticateAs(sender)
    const path = `/api/v1/posts/${post.id}/shares`
    const note = '😃'.repeat(2_000)
    await request.post(path).send({ note }).expect(400)
    onTestFinished(
      overrideDynamicConfigFieldsForTest(userProductLimitsConfig, {
        follower_distribution_note_max: 2_000,
      }),
    )
    const check = vi
      .spyOn(provider, 'requestOpenAIModeration')
      .mockResolvedValueOnce(createOpenAIModerationResponse())
    onTestFinished(() => check.mockRestore())
    const response = await request
      .post(path)
      .set('Content-Type', 'application/json')
      .send(`{"note":"${'\\ud83d\\ude03'.repeat(2_000)}"}`)
      .expect(202)
    expect(check).toHaveBeenCalled()
    const withdrawal = `/api/v1/shares/${response.body.distribution_id}`
    await request.delete(withdrawal).expect(204)
    await request.delete(withdrawal).expect(404)
  })

  it('counts a share withdrawn before the first delivery toward the daily cap', async () => {
    const [sender, creator] = await Promise.all([createTestUser(), createTestUser()])
    const post = await createTestPost({ user: creator, privacy: 'public' })
    const { distribution_id } = await sharePostWithFollowers(sender, post.id)
    await deleteShare(sender.id, distribution_id)
    await expect(sharePostWithFollowers(sender, post.id)).rejects.toMatchObject({ status: 429 })
  })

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
    await waitForRealGlideEvent(started.promise, 'the moderation request for the share note')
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
    const restore = overrideDynamicConfigFieldsForTest(userProductLimitsConfig, {
      follower_distribution_note_max: 2_000,
    })
    onTestFinished(restore)
    const note = '😃'.repeat(2_000)
    const { distribution_id } = await sendPostToFollowers(sender, post.id, {
      ...options,
      note,
    })
    restore()
    await processFollowerDistributionChunk(distribution_id)
    const page = await listNotifications(recipient.id)
    expect(Object.values(page.public_texts)).toContain(note)
  })
})
