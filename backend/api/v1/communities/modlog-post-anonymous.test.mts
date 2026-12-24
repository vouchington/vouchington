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
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestPlusMcpCaller } from '@voucha/test-helpers/mcp-plus-caller'
import { callStructuredMcpTool, optionArgs } from '@voucha/test-helpers/mcp-tool-contract'

describe('GET modlog post facts for a warning about an anonymous post', () => {
  it('links the post without naming its author to anyone but an administrator', async () => {
    const [owner, author, admin] = await Promise.all([
      createTestPlusMcpCaller(),
      createTestUser(),
      createTestPlusMcpCaller({ administrator: true }),
    ])
    const community = await insertTestCommunity({ createdById: owner.id })
    await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
    const random = createRandomString(8)
    const postId = await insertTestPost({
      title: `Anonymous modlog ${random}`,
      slug: `anonymous-modlog-${random}`,
      createdById: author.id,
      markdown: `Anonymous modlog ${random}.`,
      communityId: community.id,
      isAnonymous: true,
    })
    await insertTestCommunityPostReview({ communityId: community.id, postId })
    const { id: actionId } = await insertTestModeratorAction({
      communityId: community.id,
      actorId: owner.id,
      actionType: 'warn',
      postId,
      targetUserId: author.id,
    })
    const readRest = async (viewer: typeof owner) => {
      const request = createRequest()
      await request.authenticateAs(viewer)
      const { body } = await request.get(`/api/v1/communities/${community.id}/modlog`).expect(200)
      return body
    }
    const readTool = (viewer: typeof owner) =>
      callStructuredMcpTool(
        viewer,
        'read_community_moderation',
        optionArgs('read_modlog', { community: community.id }),
        ['community-moderation:read'],
      )

    for (const read of [readRest, readTool]) {
      const page = await read(owner)
      expect(page).toMatchObject({
        moderator_actions: { [actionId]: { post_id: postId, target_user_id: null } },
        posts: { [postId]: { title_state: 'shown', can_open: true } },
      })
      expect(JSON.stringify(page)).not.toContain(author.id)
    }
    const adminPage = await readRest(admin)
    expect(adminPage.moderator_actions[actionId].target_user_id).toBe(author.id)
    expect(JSON.stringify(adminPage.posts)).not.toContain(author.id)
  })
})
