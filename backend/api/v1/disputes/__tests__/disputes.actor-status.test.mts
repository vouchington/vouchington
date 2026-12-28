import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestPost,
  insertTestPostReview,
  insertTestReviewDispute,
  insertTestTopic,
  softDeleteUser,
} from '@voucha/test-helpers'
import { createTopicClaim } from '@services/topic-claims/create'
import { adminVerifyTopicClaim } from '@services/topic-claims/admin-verify'

async function makeDispute(options: { noUsername?: boolean; softDelete?: boolean } = {}) {
  const admin = await createTestUser({ administrator: true })
  const moderator = await createTestUser({ extraRoles: ['moderator'] })
  const reviewer = await createTestUser()
  const outsider = await createTestUser()
  const claimant = await createTestUser({ noUsername: options.noUsername })
  const suffix = crypto.randomUUID().slice(0, 8)
  const topicId = await insertTestTopic({
    name: `Dispute Viewer Topic ${suffix}`,
    slug: `dispute-viewer-topic-${suffix}`,
    createdById: admin.id,
  })
  const postId = await insertTestPost({
    title: `Dispute Viewer Review ${suffix}`,
    slug: `dispute-viewer-review-${suffix}`,
    createdById: reviewer.id,
    markdown: 'Review text.',
    postType: 'review',
  })
  await insertTestPostReview(postId, topicId, 1)
  const disputeId = await insertTestReviewDispute({
    postId,
    topicId,
    disputantUserId: claimant.id,
    claimText: `Dispute viewer claim ${suffix}`,
  })
  if (options.softDelete) await softDeleteUser(claimant.id)
  return { admin, moderator, reviewer, outsider, claimant, postId, topicId, disputeId }
}

describe('dispute actor is_deleted viewer matrix (REST)', () => {
  it('exposes is_deleted only to administrators and moderators, never to non-staff viewers', async () => {
    const named = await makeDispute()
    const unnamed = await makeDispute({ noUsername: true })
    const deleted = await makeDispute({ softDelete: true })

    for (const [, fixture, expectedDeleted] of [
      ['named', named, false],
      ['unnamed', unnamed, false],
      ['deleted', deleted, true],
    ] as const) {
      for (const viewer of [fixture.admin, fixture.moderator]) {
        const req = createRequest()
        await req.authenticateAs(viewer)
        const detail = await req.get(`/api/v1/disputes/${fixture.disputeId}`).expect(200)
        expect(detail.body.dispute.staff_context.disputant).toMatchObject({
          id: fixture.claimant.id,
          is_deleted: expectedDeleted,
        })
        const forPost = await req.get(`/api/v1/posts/${fixture.postId}/disputes`).expect(200)
        const postDispute = forPost.body.disputes.find(
          (row: { id: string }) => row.id === fixture.disputeId,
        )
        expect(postDispute?.staff_context.disputant).toMatchObject({
          id: fixture.claimant.id,
          is_deleted: expectedDeleted,
        })
      }
    }

    // Disputant (non-staff): list and detail omit disputant, staff_context, and is_deleted.
    const disputantReq = createRequest()
    await disputantReq.authenticateAs(named.claimant)
    const disputantList = await disputantReq.get('/api/v1/disputes?mine=true').expect(200)
    const disputantDetail = await disputantReq
      .get(`/api/v1/disputes/${named.disputeId}`)
      .expect(200)
    for (const body of [disputantList.body, disputantDetail.body]) {
      const json = JSON.stringify(body)
      expect(json).not.toContain('"is_deleted"')
      expect(json).not.toContain('"disputant"')
      expect(json).not.toContain('"staff_context"')
    }
    await disputantReq.get(`/api/v1/posts/${named.postId}/disputes`).expect(403)

    // Review author and unrelated non-staff member: cannot see the dispute at all.
    for (const viewer of [named.reviewer, named.outsider]) {
      const req = createRequest()
      await req.authenticateAs(viewer)
      await req.get(`/api/v1/disputes/${named.disputeId}`).expect(404)
      const list = await req.get('/api/v1/disputes').expect(200)
      expect(list.body.disputes.some((row: { id: string }) => row.id === named.disputeId)).toBe(
        false,
      )
      await req.get(`/api/v1/posts/${named.postId}/disputes`).expect(403)
    }
  })

  it('omits disputant, staff_context, and is_deleted from POST /api/v1/disputes', async () => {
    const admin = await createTestUser({ administrator: true })
    const claimant = await createTestUser({ noUsername: true })
    const reviewer = await createTestUser()
    const suffix = crypto.randomUUID().slice(0, 8)
    const topicId = await insertTestTopic({
      name: `Dispute Post Topic ${suffix}`,
      slug: `dispute-post-topic-${suffix}`,
      createdById: admin.id,
    })
    const { claim } = await createTopicClaim(claimant.id, {
      topicId,
      claimedRole: 'Issuer',
      evidence: '',
    })
    await adminVerifyTopicClaim(admin.id, claim.id)
    const postId = await insertTestPost({
      title: `Dispute Post Review ${suffix}`,
      slug: `dispute-post-review-${suffix}`,
      createdById: reviewer.id,
      markdown: 'Review text.',
      postType: 'review',
    })
    await insertTestPostReview(postId, topicId, 1)

    const req = createRequest()
    await req.authenticateAs(claimant)
    const created = await req
      .post('/api/v1/disputes')
      .set('Content-Type', 'application/json')
      .send({ post_id: postId, reason: 'other', claim_text: 'Checking response projection' })
      .expect(201)
    const json = JSON.stringify(created.body)
    expect(json).not.toContain('"is_deleted"')
    expect(json).not.toContain('"disputant"')
    expect(json).not.toContain('"staff_context"')
  })
})
