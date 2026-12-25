import { describe, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestModerationReport,
  insertTestPost,
} from '@voucha/test-helpers'
import { useFeatureFlags } from '@voucha/test-helpers/feature-flags'

async function setup(authorRole: 'owner' | 'moderator') {
  const [author, otherModerator, reporter] = await Promise.all([
    createTestUser(),
    createTestUser(),
    createTestUser(),
  ])
  const community = await insertTestCommunity({ createdById: author.id })
  await insertTestCommunityMember({
    communityId: community.id,
    userId: author.id,
    role: authorRole,
  })
  await insertTestCommunityMember({
    communityId: community.id,
    userId: otherModerator.id,
    role: authorRole === 'owner' ? 'moderator' : 'owner',
  })
  const postId = await insertTestPost({
    createdById: author.id,
    slug: `own-content-${crypto.randomUUID().slice(0, 8)}`,
    title: 'Moderator own content',
    markdown: 'Body',
    communityId: community.id,
  })
  const reportId = await insertTestModerationReport({
    reporterUserId: reporter.id,
    entityType: 'post',
    entityId: postId,
  })
  return { author, otherModerator, community, reportId }
}

describe.each(['owner', 'moderator'] as const)(
  'reports about a %s own content: community report routes',
  authorRole => {
    useFeatureFlags('moderationQueueClaims')
    it('returns 403 to the author on resolve, claim, thread, escalate and de-escalate', async () => {
      const { author, community, reportId } = await setup(authorRole)
      const base = `/api/v1/communities/${community.slug}/reports/${reportId}`
      const request = createRequest()
      await request.authenticateAs(author)

      await request.patch(base).send({ status: 'reviewed' }).expect(403)
      await request.put(`${base}/claim`).expect(403)
      await request.post(`${base}/mod-internal-thread`).expect(403)
      await request.post(`${base}/escalation`).expect(403)
      await request.delete(`${base}/escalation`).expect(403)
    })

    it('lets another moderator open the thread and escalate', async () => {
      const { otherModerator, community, reportId } = await setup(authorRole)
      const base = `/api/v1/communities/${community.slug}/reports/${reportId}`
      const request = createRequest()
      await request.authenticateAs(otherModerator)

      await request.post(`${base}/mod-internal-thread`).expect(200)
      await request.post(`${base}/escalation`).expect(204)
      await request.delete(`${base}/escalation`).expect(204)
    })
  },
)
