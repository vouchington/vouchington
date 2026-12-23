import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestCommunity,
  insertTestModerationReport,
  insertTestPost,
} from '@voucha/test-helpers'
import { getTestModerationReportCaseId } from '@voucha/test-helpers/entities/moderation-reports'
import { createTestPlusMcpCaller } from '@voucha/test-helpers/mcp-plus-caller'
import { callStructuredMcpTool, optionArgs } from '@voucha/test-helpers/mcp-tool-contract'

type McpCaller = Awaited<ReturnType<typeof createTestPlusMcpCaller>>
type Action = {
  action_type: string
  reason: string | null
  report_id: string | null
  target_user_id: string | null
}

describe('community modlog: what a warning entry names', () => {
  let admin: McpCaller
  let moderator: McpCaller
  let authorId: string
  let communityId: string
  let warned: { reason: string; reportId: string; links: string[] }[]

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
    warned = await Promise.all(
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
        const reason = `Broke a rule ${crypto.randomUUID()}`
        const issued = await request
          .post(`/api/v1/communities/${communityId}/warnings`)
          .send({ reportId, reason })
          .expect(201)
        const caseId = await getTestModerationReportCaseId(reportId)
        return { reason, reportId, links: [reportId, caseId, issued.body.warning.id as string] }
      }),
    )
  })

  /** The two warn entries, found by reason: the report ID is not there for everyone. */
  function warnEntries(actions: Record<string, Action>) {
    return warned.map(
      ({ reason }) =>
        Object.values(actions).find(
          // The agent tool wraps free text as untrusted, so the reason is matched within it.
          action => action.action_type === 'warn' && action.reason?.includes(reason),
        )!,
    )
  }

  async function readRest(user: McpCaller) {
    const request = createRequest()
    await request.authenticateAs(user)
    const response = await request.get(`/api/v1/communities/${communityId}/modlog`).expect(200)
    return warnEntries(response.body.moderator_actions)
  }

  async function readTool(user: McpCaller) {
    const page = await callStructuredMcpTool(
      user,
      'read_community_moderation',
      optionArgs('read_modlog', { community: communityId }),
      ['community-moderation:read'],
    )
    return warnEntries(page.moderator_actions as Record<string, Action>)
  }

  describe.each([
    ['REST', readRest],
    ['MCP', readTool],
  ])('over %s', (_surface, read) => {
    it('hides whom and which report a warning was about from platform moderators', async () => {
      const entries = await read(moderator)
      for (const [index, entry] of entries.entries()) {
        expect(entry).toMatchObject({ target_user_id: null, report_id: null })
        for (const link of [authorId, ...warned[index]!.links])
          expect(JSON.stringify(entry)).not.toContain(link)
      }
    })

    it('shows warning targets and reports to administrators', async () => {
      expect(await read(admin)).toMatchObject(
        warned.map(({ reportId }) => ({ target_user_id: authorId, report_id: reportId })),
      )
    })
  })
})
