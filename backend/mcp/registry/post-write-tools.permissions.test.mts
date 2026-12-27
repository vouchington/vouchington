import { updateTestUserUiLocale } from '@voucha/test-helpers/entities/users'
import { reportFeedbackForPost } from '@voucha/test-helpers/entities/moderation-training-feedbacks'
import { getModerationReportById } from '@services/moderation-reports/get-by-id'
import { listNotifications } from '@services/notifications/list'
import { describe, expect, it } from 'vitest'
import {
  createTestMembership,
  createTestUser,
  insertTestCommunity,
  insertTestModerationReport,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
  insertTestPost,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  callRejectedMcpTool,
  callStructuredMcpTool,
  optionArgs,
} from '@voucha/test-helpers/mcp-tool-contract'
import { getPostByAny } from '@services/posts'
import { withCapturedTestQueries } from '@voucha/test-helpers/query-capture'

const SCOPES = ['posts:read', 'posts:write'] as const

async function caller(administrator = false) {
  const user = await createTestUser({ administrator })
  await createTestMembership({ user_id: user.id, plan: 'plus' })
  return { ...user, membership_plan: 'plus' as const }
}

async function root(authorId: string, privacy: 'public' | 'private' = 'public') {
  return insertTestPost({
    title: `Before ${crypto.randomUUID()}`,
    slug: crypto.randomUUID(),
    markdown: 'Before',
    createdById: authorId,
    privacy,
    broadcast: privacy === 'private' ? 'users' : 'everyone',
    clearanceStatus: 'approved',
  })
}

async function rejectedStatus(
  user: Awaited<ReturnType<typeof caller>>,
  tool: 'act_on_post' | 'delete_post',
  args: Record<string, unknown>,
) {
  return (
    JSON.parse(await callRejectedMcpTool(user, tool, args, SCOPES)) as {
      error: { status: number }
    }
  ).error.status
}

describe('delegated post permissions against REST', () => {
  it('lets an administrator edit another author’s public post on both surfaces', async () => {
    const [author, admin] = await Promise.all([caller(), caller(true)])
    const restId = await root(author.id)
    const mcpId = await root(author.id)
    const request = createRequest()
    await request.authenticateAs(admin)
    await request.patch(`/api/v1/posts/${restId}`).send({ title: 'REST edit' }).expect(200)
    expect(
      await callStructuredMcpTool(
        admin,
        'act_on_post',
        optionArgs('edit', { id: mcpId, title: 'MCP edit' }),
        SCOPES,
      ),
    ).toMatchObject({ post: { id: mcpId, title: 'MCP edit' } })
    expect((await getPostByAny(restId, { readOnly: false }))?.title).toBe('REST edit')
  })

  it('hides another author’s private post from an administrator’s credential', async () => {
    const [author, admin] = await Promise.all([caller(), caller(true)])
    const id = await root(author.id, 'private')
    const request = createRequest()
    await request.authenticateAs(admin)
    await request.patch(`/api/v1/posts/${id}`).send({ title: 'REST edit' }).expect(200)
    expect(
      await rejectedStatus(admin, 'act_on_post', optionArgs('edit', { id, title: 'No' })),
    ).toBe(404)
  })

  it('denies a non-administrator editing another author’s public post as REST does', async () => {
    const [author, other] = await Promise.all([caller(), caller()])
    const id = await root(author.id)
    const request = createRequest()
    await request.authenticateAs(other)
    await request.patch(`/api/v1/posts/${id}`).send({ title: 'No' }).expect(403)
    expect(
      await rejectedStatus(other, 'act_on_post', optionArgs('edit', { id, title: 'No' })),
    ).toBe(403)
  })

  it('lets a community moderator delete a public comment on both surfaces, but not its root', async () => {
    const [author, moderator] = await Promise.all([caller(), caller()])
    const community = await insertTestCommunity({ createdById: author.id })
    await insertTestCommunityMember({ communityId: community.id, userId: author.id, role: 'owner' })
    await insertTestCommunityMember({
      communityId: community.id,
      userId: moderator.id,
      role: 'moderator',
    })
    const rootId = await insertTestPost({
      title: `Community ${crypto.randomUUID()}`,
      slug: crypto.randomUUID(),
      markdown: 'Root',
      createdById: author.id,
      communityId: community.id,
      clearanceStatus: 'approved',
    })
    await insertTestCommunityPostReview({
      communityId: community.id,
      postId: rootId,
      submittedById: author.id,
    })
    const comment = () =>
      insertTestPost({
        postType: 'comment',
        title: '',
        slug: crypto.randomUUID(),
        markdown: 'Comment',
        createdById: author.id,
        communityId: community.id,
        rootId,
        parentId: rootId,
        clearanceStatus: 'approved',
      })
    const [restId, mcpId] = await Promise.all([comment(), comment()])
    const reportId = await insertTestModerationReport({
      entityId: mcpId,
      entityType: 'comment',
      reporterUserId: moderator.id,
    })
    const request = createRequest()
    await request.authenticateAs(moderator)
    await request.delete(`/api/v1/posts/${restId}`).expect(200)
    const { result, queries } = await withCapturedTestQueries(() =>
      callStructuredMcpTool(moderator, 'delete_post', { id: mcpId }, SCOPES),
    )
    expect(result).toEqual({
      success: true,
      outcome: 'deleted',
      message: 'Deleted.',
    })
    expect(queries.filter(item => item.text.includes('getCommunityMember'))).toHaveLength(2)
    expect(
      queries.filter(item => item.text.includes('lockDelegatedPostCommunity.membership')),
    ).toHaveLength(0)
    expect(await getPostByAny(mcpId, { readOnly: false })).toBeNull()
    expect(await getModerationReportById(reportId)).toMatchObject({ status: 'actioned' })
    expect(await reportFeedbackForPost(mcpId)).toEqual([])
    const notices = Object.values((await listNotifications(author.id)).notifications)
    expect(new Set(notices.map(row => row.post_id))).toEqual(new Set([restId, mcpId]))
    expect(notices).toHaveLength(2)
    for (const notice of notices)
      expect(notice).toMatchObject({
        kind: 'post_removed',
        community_id: community.id,
        target_intent: 'notifications_inbox',
        target_path: null,
        actor_user_id: null,
      })
    await request.delete(`/api/v1/posts/${rootId}`).expect(403)
    expect(await rejectedStatus(moderator, 'delete_post', { id: rootId })).toBe(403)
  })

  it.each([
    ['REST', 'en', ''],
    ['MCP', 'en', 'on the website'],
    ['MCP', 'fr', 'sur le site'],
    ['MCP', 'es', 'en el sitio web'],
    ['MCP', 'pt', 'no site'],
  ] as const)(
    'distinguishes removal from permanent deletion through %s in %s',
    async (transport, locale, text) => {
      const admin = await caller(true)
      await updateTestUserUiLocale(admin.id, locale)
      const author = await caller()
      const community = await insertTestCommunity({ createdById: author.id })
      const id = await insertTestPost({
        createdById: author.id,
        communityId: community.id,
        slug: crypto.randomUUID(),
        title: 'Two steps',
        markdown: 'Discussion',
        clearanceStatus: 'approved',
      })
      await insertTestCommunityPostReview({
        communityId: community.id,
        postId: id,
        submittedById: author.id,
      })
      const request = createRequest()
      await request.authenticateAs(admin)
      const remove = async () =>
        transport === 'REST'
          ? (await request.delete(`/api/v1/posts/${id}`).expect(200)).body
          : callStructuredMcpTool(admin, 'delete_post', { id }, SCOPES)
      const reportId = await insertTestModerationReport({
        entityId: id,
        entityType: 'post',
        reporterUserId: admin.id,
      })
      const first = await remove()
      expect(await getModerationReportById(reportId)).toMatchObject({ status: 'actioned' })
      expect(await reportFeedbackForPost(id)).toHaveLength(transport === 'REST' ? 1 : 0)
      expect(first).toMatchObject({ outcome: 'removed_from_community' })
      expect(first.message ?? '').toContain(text)
      expect(await rejectedStatus(admin, 'delete_post', { id })).toBe(404)
      await request.delete(`/api/v1/posts/${id}`).expect(409)
      const detail = await request.get(`/api/v1/posts/${id}`).expect(200)
      expect(detail.body.post.removed_from_community).toBe(true)
      expect(
        (await request.delete(`/api/v1/posts/${id}?expected_removed=true`).expect(200)).body,
      ).toEqual({
        outcome: 'deleted',
      })
      expect(await getPostByAny(id, { readOnly: false })).toBeNull()
    },
  )

  it('uses the REST story edit result for a reachable story root', async () => {
    const admin = await caller(true)
    const makeStory = () =>
      insertTestPost({
        postType: 'story',
        title: `Story ${crypto.randomUUID()}`,
        slug: crypto.randomUUID(),
        markdown: '',
        createdById: admin.id,
        clearanceStatus: 'approved',
      })
    const [restId, mcpId] = await Promise.all([makeStory(), makeStory()])
    const request = createRequest()
    await request.authenticateAs(admin)
    await request.patch(`/api/v1/posts/${restId}`).send({ title: 'REST story' }).expect(200)
    expect(
      await callStructuredMcpTool(
        admin,
        'act_on_post',
        optionArgs('edit', { id: mcpId, title: 'MCP story' }),
        SCOPES,
      ),
    ).toMatchObject({ post: { id: mcpId, title: 'MCP story' } })
    await request.delete(`/api/v1/posts/${restId}`).expect(200)
    expect(await callStructuredMcpTool(admin, 'delete_post', { id: mcpId }, SCOPES)).toEqual({
      success: true,
      outcome: 'deleted',
      message: 'Deleted.',
    })
  })
})
