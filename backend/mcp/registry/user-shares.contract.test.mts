import { describe, expect, it, onTestFinished, vi } from 'vitest'
import * as provider from '@modules/openai-utils/moderate'
import {
  blockUser,
  createOpenAIModerationResponse,
  createTestUser,
  createTestPost,
} from '@voucha/test-helpers'
import { optionArgs, callStructuredMcpTool } from '@voucha/test-helpers/mcp-tool-contract'
import { createRequest } from '@voucha/test-helpers/api/server'
import { sharePostWithFollowers, deleteShare } from '@services/follower-distributions'

describe('read_users.shares', () => {
  it('returns only the distribution, date and wrapped note when the author blocks the sharer', async () => {
    const [owner, author] = await Promise.all([createTestUser(), createTestUser()])
    const post = await createTestPost({ user: author, privacy: 'public' })
    const check = vi
      .spyOn(provider, 'requestOpenAIModeration')
      .mockResolvedValueOnce(createOpenAIModerationResponse())
    onTestFinished(() => check.mockRestore())
    const note = 'Read this later'
    const { distribution_id } = await sharePostWithFollowers(owner, post.id, note)
    expect(check).toHaveBeenCalled()
    await blockUser(author, owner)
    const page = await callStructuredMcpTool(
      { ...owner, membership_plan: null },
      'read_users',
      optionArgs('shares', { user_id: owner.id }),
      ['users:read'],
    )
    expect(page.results).toEqual([
      {
        id: distribution_id,
        shared_at: expect.any(String),
        unavailable: true,
        note: expect.stringMatching(
          /^<external-content source="user" contentType="note">\s*Read this later\s*<\/external-content>/,
        ),
      },
    ])
  })

  it('returns the same public share as REST and immediately drops a withdrawn share', async () => {
    const [owner, reader] = await Promise.all([createTestUser(), createTestUser()])
    const post = await createTestPost({ user: reader, privacy: 'public' })
    const { distribution_id } = await sharePostWithFollowers(owner, post.id)
    const readShares = () =>
      callStructuredMcpTool(
        { ...reader, membership_plan: null },
        'read_users',
        optionArgs('shares', { user_id: owner.id }),
        ['users:read'],
      )
    const page = await createRequest().get(`/api/v1/users/${owner.id}/shares`).expect(200)
    expect(page.body.results).toHaveLength(1)
    expect(await readShares()).toMatchObject({
      success: true,
      results: [{ id: page.body.results[0].id, entity_id: post.id, note: null }],
    })
    await deleteShare(owner.id, distribution_id)
    expect(await readShares()).toMatchObject({ success: true, results: [] })
  })
})
