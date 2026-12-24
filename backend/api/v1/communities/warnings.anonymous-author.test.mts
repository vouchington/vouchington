import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestModerationReport,
  insertTestPost,
} from '@voucha/test-helpers'
import { createTestPlusMcpCaller } from '@voucha/test-helpers/mcp-plus-caller'
import { callStructuredMcpTool, optionArgs } from '@voucha/test-helpers/mcp-tool-contract'

type McpCaller = Awaited<ReturnType<typeof createTestPlusMcpCaller>>
type Body = Record<string, unknown>

describe('community warnings: what links a warning to a report', () => {
  let admin: McpCaller
  let platformModerator: McpCaller
  let communityModerator: McpCaller
  let communityId: string
  let reporterId: string

  beforeAll(async () => {
    const [adminUser, platform, owner, reporter] = await Promise.all([
      createTestPlusMcpCaller({ administrator: true }),
      createTestPlusMcpCaller({ extraRoles: ['moderator'] }),
      createTestPlusMcpCaller(),
      createTestUser(),
    ])
    admin = adminUser
    platformModerator = platform
    communityModerator = owner
    reporterId = reporter.id
    communityId = (await insertTestCommunity({ createdById: owner.id })).id
    await insertTestCommunityMember({ communityId, userId: owner.id, role: 'owner' })
  })

  async function reportedPost(isAnonymous: boolean) {
    const author = await createTestUser()
    const postId = await insertTestPost({
      createdById: author.id,
      communityId,
      slug: `community-warn-link-${crypto.randomUUID()}`,
      title: 'Reported post',
      markdown: 'Reported content',
      isAnonymous,
    })
    const reportId = await insertTestModerationReport({
      reporterUserId: reporterId,
      entityType: 'post',
      entityId: postId,
      communityId,
    })
    return { authorId: author.id, reportId }
  }

  async function post(user: McpCaller, body: Body) {
    const request = createRequest()
    await request.authenticateAs(user)
    return request
      .post(`/api/v1/communities/${communityId}/warnings`)
      .send({ reason: 'Broke a rule', ...body })
  }

  async function warnRest(user: McpCaller, body: Body) {
    const response = await post(user, body)
    expect(response.status).toBe(201)
    return response.body.warning as Body
  }

  async function warnTool(user: McpCaller, body: Body) {
    const result = await callStructuredMcpTool(
      user,
      'add_community_moderation',
      optionArgs('issue_warning', { community: communityId, reason: 'Broke a rule', ...body }),
      ['community-moderation:read', 'community-moderation:write'],
    )
    return result.warning as Body
  }

  describe.each([
    ['REST', warnRest],
    ['MCP', warnTool],
  ])('over %s', (_surface, warn) => {
    it.each([true, false])(
      'hides the link from community and platform moderators (anonymous: %s)',
      async isAnonymous => {
        for (const viewer of [communityModerator, platformModerator]) {
          const { authorId, reportId } = await reportedPost(isAnonymous)
          const warning = await warn(viewer, { reportId })
          expect(warning).toMatchObject({ user_id: null, case_id: null, report_id: null })
          expect(JSON.stringify(warning)).not.toContain(authorId)
        }
      },
    )

    it.each([true, false])(
      'shows an administrator the whole warning (anonymous: %s)',
      async isAnonymous => {
        const { authorId, reportId } = await reportedPost(isAnonymous)
        expect(await warn(admin, { reportId })).toMatchObject({
          user_id: authorId,
          case_id: expect.any(String),
          report_id: reportId,
        })
      },
    )
  })

  it('refuses a user ID sent with a report, whoever it names', async () => {
    const { authorId, reportId } = await reportedPost(true)
    const right = await post(communityModerator, { reportId, userId: authorId })
    const wrong = await post(communityModerator, { reportId, userId: reporterId })
    expect([right.status, right.body]).toEqual([wrong.status, wrong.body])
    expect(right.status).toBe(422)
  })
})
