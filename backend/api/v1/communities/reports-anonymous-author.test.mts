import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityPostReview,
  insertTestModerationReport,
  insertTestPendingCommunityPostReview,
  insertTestPost,
} from '@voucha/test-helpers'
import { createTestPlusMcpCaller } from '@voucha/test-helpers/mcp-plus-caller'
import { callStructuredMcpTool, optionArgs } from '@voucha/test-helpers/mcp-tool-contract'
import type { PrivateUser } from '@services/users/types'

type Target = { entity_id: string; target_user_id: string | null }
type McpCaller = Awaited<ReturnType<typeof createTestPlusMcpCaller>>

describe('community report reads: author of an anonymous post', () => {
  let admin: McpCaller
  let moderator: McpCaller
  let author: PrivateUser
  let communityId: string
  let anonymousId: string
  let namedId: string
  let ownId: string
  let pendingId: string

  beforeAll(async () => {
    let reporter: PrivateUser
    let owner: PrivateUser
    ;[admin, moderator, author, reporter, owner] = await Promise.all([
      createTestPlusMcpCaller({ administrator: true }),
      createTestPlusMcpCaller({ extraRoles: ['moderator'] }),
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    communityId = (await insertTestCommunity({ createdById: owner.id })).id
    const insert = (createdById: string, isAnonymous: boolean) =>
      insertTestPost({
        createdById,
        communityId,
        slug: `community-anonymous-author-${crypto.randomUUID()}`,
        title: 'Reported post',
        markdown: 'Reported content',
        isAnonymous,
      })
    ;[anonymousId, namedId, ownId, pendingId] = await Promise.all([
      insert(author.id, true),
      insert(author.id, false),
      insert(moderator.id, true),
      insert(author.id, true),
    ])
    await insertTestPendingCommunityPostReview({
      communityId,
      postId: pendingId,
      submittedById: author.id,
    })
    for (const postId of [anonymousId, namedId, ownId]) {
      await insertTestCommunityPostReview({ communityId, postId })
      await insertTestModerationReport({
        reporterUserId: reporter.id,
        entityType: 'post',
        entityId: postId,
      })
    }
  })

  function authors(rows: Target[], ids: string[]) {
    return ids.map(id => rows.find(row => row.entity_id === id)?.target_user_id)
  }

  async function readRest(user: McpCaller, path: string) {
    const request = createRequest()
    await request.authenticateAs(user)
    const response = await request.get(`/api/v1/communities/${communityId}/${path}`).expect(200)
    expect(JSON.stringify(response.body)).not.toContain('is_anonymous')
    return response.body
  }

  async function readTool(user: McpCaller) {
    const page = await callStructuredMcpTool(
      user,
      'read_community_moderation',
      optionArgs('list_pending_reports', { community: communityId }),
      ['community-moderation:read'],
    )
    expect(JSON.stringify(page)).not.toContain('is_anonymous')
    return page.reports as Target[]
  }

  describe.each([
    ['moderator', () => moderator, () => [null, author.id, moderator.id]],
    ['administrator', () => admin, () => [author.id, author.id, moderator.id]],
  ])('for a platform %s', (_role, viewer, expected) => {
    it('applies the rule to pending reports over REST', async () => {
      const body = await readRest(viewer(), 'reports/pending')
      expect(authors(body.reports, [anonymousId, namedId, ownId])).toEqual(expected())
    })

    it('applies the rule to pending reports over MCP', async () => {
      expect(authors(await readTool(viewer()), [anonymousId, namedId, ownId])).toEqual(expected())
    })

    it('applies the rule to the moderation queue', async () => {
      const body = await readRest(viewer(), 'moderation-queue')
      expect(authors(body.entries, [anonymousId, namedId, ownId])).toEqual(expected())
      expect(authors(body.entries, [pendingId])).toEqual([expected()[0]])
    })
  })
})
