import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestCommunity,
  insertTestModerationReport,
  insertTestPost,
} from '@voucha/test-helpers'
import { createTestPlusMcpCaller } from '@voucha/test-helpers/mcp-plus-caller'
import { callStructuredMcpTool, optionArgs } from '@voucha/test-helpers/mcp-tool-contract'

type McpCaller = Awaited<ReturnType<typeof createTestPlusMcpCaller>>
type Action = { action_type: string; report_id: string | null; target_user_id: string | null }

describe('community modlog: target of a warning', () => {
  let admin: McpCaller
  let moderator: McpCaller
  let authorId: string
  let communityId: string
  let reportIds: string[]

  beforeAll(async () => {
    const [adminUser, moderatorUser, author, reporter, owner] = await Promise.all([
      createTestPlusMcpCaller({ administrator: true }),
      createTestPlusMcpCaller({ extraRoles: ['moderator'] }),
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    admin = adminUser
    moderator = moderatorUser
    authorId = author.id
    communityId = (await insertTestCommunity({ createdById: owner.id })).id
    const request = createRequest()
    await request.authenticateAs(moderator)
    reportIds = await Promise.all(
      [true, false].map(async isAnonymous => {
        const postId = await insertTestPost({
          createdById: authorId,
          communityId,
          slug: `modlog-warn-target-${crypto.randomUUID()}`,
          title: 'Reported post',
          markdown: 'Reported content',
          isAnonymous,
        })
        const reportId = await insertTestModerationReport({
          reporterUserId: reporter.id,
          entityType: 'post',
          entityId: postId,
        })
        await request
          .post(`/api/v1/communities/${communityId}/warnings`)
          .send({ reportId, reason: 'Broke a rule', userId: reporter.id })
          .expect(201)
        return reportId
      }),
    )
  })

  function warnTargets(actions: Record<string, Action>) {
    return reportIds.map(
      reportId =>
        Object.values(actions).find(
          action => action.action_type === 'warn' && action.report_id === reportId,
        )?.target_user_id,
    )
  }

  async function readRest(user: McpCaller) {
    const request = createRequest()
    await request.authenticateAs(user)
    const response = await request.get(`/api/v1/communities/${communityId}/modlog`).expect(200)
    return warnTargets(response.body.moderator_actions)
  }

  async function readTool(user: McpCaller) {
    const page = await callStructuredMcpTool(
      user,
      'read_community_moderation',
      optionArgs('read_modlog', { community: communityId }),
      ['community-moderation:read'],
    )
    return warnTargets(page.moderator_actions as Record<string, Action>)
  }

  describe.each([
    ['REST', readRest],
    ['MCP', readTool],
  ])('over %s', (_surface, read) => {
    it('hides warning targets from platform moderators', async () => {
      expect(await read(moderator)).toEqual([null, null])
    })

    it('shows warning targets to administrators', async () => {
      expect(await read(admin)).toEqual([authorId, authorId])
    })
  })
})
