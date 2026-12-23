import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
  insertTestPost,
  updateTestCommunityPostReviewState,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { createTestPlusMcpCaller } from '@voucha/test-helpers/mcp-plus-caller'
import { callStructuredMcpTool, optionArgs } from '@voucha/test-helpers/mcp-tool-contract'
import { createModerationAppeal } from '@services/moderation-appeals/create'
import { parseCreateModerationAppealInput } from '@services/moderation-appeals/parse'

type McpCaller = Awaited<ReturnType<typeof createTestPlusMcpCaller>>
type Action = {
  action_type: string
  moderation_appeal_id: string | null
  target_user_id: string | null
}

describe('community modlog: target of an appeal decision', () => {
  let admin: McpCaller
  let platformModerator: McpCaller
  let communityModerator: McpCaller
  let authorId: string
  let communityId: string
  let appealIds: string[]

  beforeAll(async () => {
    const [adminUser, platformUser, communityUser, author, owner] = await Promise.all([
      createTestPlusMcpCaller({ administrator: true }),
      createTestPlusMcpCaller({ extraRoles: ['moderator'] }),
      createTestPlusMcpCaller(),
      createTestUser(),
      createTestUser(),
    ])
    admin = adminUser
    platformModerator = platformUser
    communityModerator = communityUser
    authorId = author.id
    communityId = (await insertTestCommunity({ createdById: owner.id })).id
    await insertTestCommunityMember({
      communityId,
      userId: communityModerator.id,
      role: 'moderator',
    })
    const request = createRequest()
    await request.authenticateAs(admin)
    appealIds = await Promise.all(
      ['accept', 'deny'].map(async action => {
        const postId = await insertTestPost({
          createdById: authorId,
          communityId,
          slug: `modlog-appeal-target-${crypto.randomUUID()}`,
          title: 'Removed post',
          markdown: 'Removed content',
          isAnonymous: true,
        })
        await insertTestCommunityPostReview({ communityId, postId })
        await updateTestCommunityPostReviewState({ communityId, postId, unpublishedAt: new Date() })
        const input = parseCreateModerationAppealInput({
          target_type: 'removal',
          target_id: postId,
          appeal_reason: 'Please review',
        })
        const { appeal } = await createModerationAppeal(author, WEB_PROVENANCE, input)
        const url = `/api/v1/appeals/${appeal.id}`
        await request.patch(url).send({ public_response: 'Reviewed' }).expect(200)
        await request.post(`${url}/approval`).expect(200)
        await request.post(`${url}/delivery`).expect(200)
        await request.post(`${url}/resolution`).send({ action }).expect(200)
        return appeal.id
      }),
    )
  })

  /** The targets of the accepted then the dismissed appeal's log entry. */
  function appealTargets(actions: Record<string, Action>) {
    return ['resolve_appeal', 'dismiss_appeal'].map(
      (actionType, index) =>
        Object.values(actions).find(
          action =>
            action.action_type === actionType && action.moderation_appeal_id === appealIds[index],
        )?.target_user_id,
    )
  }

  async function readRest(user: McpCaller) {
    const request = createRequest()
    await request.authenticateAs(user)
    const response = await request.get(`/api/v1/communities/${communityId}/modlog`).expect(200)
    return appealTargets(response.body.moderator_actions)
  }

  async function readTool(user: McpCaller) {
    const page = await callStructuredMcpTool(
      user,
      'read_community_moderation',
      optionArgs('read_modlog', { community: communityId }),
      ['community-moderation:read'],
    )
    return appealTargets(page.moderator_actions as Record<string, Action>)
  }

  describe.each([
    ['REST', readRest],
    ['MCP', readTool],
  ])('over %s', (_surface, read) => {
    it('hides appeal targets from community and platform moderators', async () => {
      expect(await read(communityModerator)).toEqual([null, null])
      expect(await read(platformModerator)).toEqual([null, null])
    })

    it('shows appeal targets to administrators', async () => {
      expect(await read(admin)).toEqual([authorId, authorId])
    })
  })
})
