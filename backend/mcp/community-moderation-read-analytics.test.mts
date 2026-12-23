import { describe, expect, it } from 'vitest'
import {
  createRandomString,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
  insertTestModeratorAction,
  insertTestPost,
} from '@voucha/test-helpers'
import { createTestPlusMcpCaller } from '@voucha/test-helpers/mcp-plus-caller'
import { callStructuredMcpTool, optionArgs } from '@voucha/test-helpers/mcp-tool-contract'

describe('community moderation MCP read_modlog', () => {
  it('returns the posts history names, with their titles marked as outside text', async () => {
    const owner = await createTestPlusMcpCaller()
    const author = await createTestUser()
    const community = await insertTestCommunity({ createdById: owner.id })
    await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
    const random = createRandomString(10)
    const postId = await insertTestPost({
      title: `Removed ${random}`,
      slug: `removed-${random}`,
      createdById: author.id,
      markdown: random,
      communityId: community.id,
    })
    await insertTestCommunityPostReview({ communityId: community.id, postId })
    await insertTestModeratorAction({
      communityId: community.id,
      actorId: owner.id,
      actionType: 'remove',
      postId,
    })

    const result = await callStructuredMcpTool(
      { ...owner, membership_plan: null },
      'read_community_moderation',
      optionArgs('read_modlog', { community: community.slug }),
      ['community-moderation:read'],
    )

    const post = (result.posts as Record<string, { state: string; title: string }>)[postId]
    expect(post?.state).toBe('available')
    expect(post?.title).toContain(`Removed ${random}`)
    expect(post?.title).not.toBe(`Removed ${random}`)
  })
})
