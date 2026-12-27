import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
  insertTestModerationReport,
  insertTestPost,
} from '@voucha/test-helpers'

describe('report targets awaiting approval', () => {
  const reporter = createRequest()
  const staff = createRequest()
  const moderator = createRequest()
  let queue: string
  let pending: string
  let approved: string
  let post: string

  beforeAll(async () => {
    const [owner, author, member, admin, mod] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
      createTestUser({ administrator: true }),
      createTestUser(),
    ])
    const { id: communityId } = await insertTestCommunity({ createdById: owner.id })
    queue = `/api/v1/communities/${communityId}/moderation-queue`
    await insertTestCommunityMember({ communityId, userId: member.id })
    await insertTestCommunityMember({ communityId, userId: mod.id, role: 'moderator' })
    await reporter.authenticateAs(member)
    await staff.authenticateAs(admin)
    await moderator.authenticateAs(mod)

    const base = { communityId, createdById: author.id, title: '', markdown: 'Thread' }
    const rootId = await insertTestPost({ ...base, slug: crypto.randomUUID() })
    post = await insertTestPost({
      ...base,
      slug: crypto.randomUUID(),
      title: 'Awaiting clearance',
      clearanceStatus: 'pending',
    })
    for (const postId of [rootId, post]) {
      await insertTestCommunityPostReview({ communityId, postId })
    }
    const comment = { ...base, rootId, parentId: rootId, postType: 'comment' as const }
    pending = await insertTestPost({
      ...comment,
      slug: crypto.randomUUID(),
      markdown: 'Pending comment',
      clearanceStatus: 'pending',
    })
    approved = await insertTestPost({
      ...comment,
      slug: crypto.randomUUID(),
      markdown: 'Approved comment',
    })
    for (const entityId of [pending, approved, post]) {
      await insertTestModerationReport({
        reporterUserId: member.id,
        entityId,
        entityType: entityId === post ? 'post' : 'comment',
      })
    }
  })

  it.each(['queue', 'history'])('masks pending targets in member %s', async surface => {
    const response = await reporter.get(surface === 'queue' ? queue : '/api/v1/reports').expect(200)
    const rows = surface === 'queue' ? response.body.entries : response.body.results
    for (const entity_id of [pending, post]) {
      expect(rows).toContainEqual(
        expect.objectContaining({
          entity_id,
          target_label: '[Private content]',
          target_content: null,
          target_path: null,
        }),
      )
    }
    expect(rows).toContainEqual(
      expect.objectContaining({
        entity_id: approved,
        target_label: 'Approved comment',
        target_path: expect.any(String),
      }),
    )
  })

  it.each([
    ['staff', staff],
    ['moderator', moderator],
  ] as const)('keeps labels for %s', async (_, viewer) => {
    const response = await viewer.get(queue).expect(200)
    expect(response.body.entries).toContainEqual(
      expect.objectContaining({
        entity_id: pending,
        target_label: 'Pending comment',
      }),
    )
  })
})
