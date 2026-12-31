import { describe, expect, it } from 'vitest'
import { createTestUser, createTestPost } from '@voucha/test-helpers'
import { optionArgs, callStructuredMcpTool } from '@voucha/test-helpers/mcp-tool-contract'
import { createRequest } from '@voucha/test-helpers/api/server'
import { sharePostWithFollowers, deleteShare } from '@services/follower-distributions'

describe('read_users.shares', () => {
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
