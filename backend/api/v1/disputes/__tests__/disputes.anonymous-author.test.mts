import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestTopic,
  insertTestPost,
  insertTestPostReview,
} from '@voucha/test-helpers'
import { createTopicClaim } from '@services/topic-claims/create'
import { adminVerifyTopicClaim } from '@services/topic-claims/admin-verify'
import { parseCreateReviewDisputeInput } from '@services/review-disputes/parse'
import { createReviewDispute } from '@services/review-disputes/create'
import type { PrivateUser } from '@services/users/types'

describe('review disputes: author of an anonymous review', () => {
  let admin: PrivateUser
  let moderator: PrivateUser
  let claimant: PrivateUser
  let author: PrivateUser
  let topicId: string

  beforeAll(async () => {
    ;[admin, moderator, claimant, author] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser({ extraRoles: ['moderator'] }),
      createTestUser(),
      createTestUser(),
    ])
    topicId = await insertTestTopic({
      name: `Anonymous dispute topic ${crypto.randomUUID()}`,
      slug: `anonymous-dispute-topic-${crypto.randomUUID()}`,
      createdById: claimant.id,
    })
    const { claim } = await createTopicClaim(claimant.id, {
      topicId,
      claimedRole: 'Issuer',
      evidence: '',
    })
    await adminVerifyTopicClaim(admin.id, claim.id)
  })

  async function disputeReview(createdById: string, isAnonymous: boolean) {
    const postId = await insertTestPost({
      title: 'Disputed review',
      slug: `anonymous-dispute-post-${crypto.randomUUID()}`,
      createdById,
      markdown: 'A disputed review.',
      postType: 'review',
      isAnonymous,
    })
    await insertTestPostReview(postId, topicId, 1)
    const { dispute } = await createReviewDispute(
      claimant,
      parseCreateReviewDisputeInput({ post_id: postId, reason: 'other', claim_text: 'Disputed' }),
    )
    return { postId, disputeId: dispute.id }
  }

  async function readAuthors(user: PrivateUser, createdById: string, isAnonymous: boolean) {
    // Each viewer exercises the first and only approval of a fresh dispute.
    const { postId, disputeId } = await disputeReview(createdById, isAnonymous)
    const request = createRequest()
    await request.authenticateAs(user)
    const detail = await request.get(`/api/v1/disputes/${disputeId}`).expect(200)
    const primary = await request
      .get(`/api/v1/disputes/${disputeId}?consistency=primary`)
      .expect(200)
    const forPost = await request.get(`/api/v1/posts/${postId}/disputes`).expect(200)
    const drafted = await request
      .patch(`/api/v1/disputes/${disputeId}`)
      .send({ internal_notes: 'Checked' })
      .expect(200)
    const approved = await request
      .patch(`/api/v1/disputes/${disputeId}`)
      .send({ public_response: 'Reviewed' })
      .expect(200)
      .then(() =>
        request
          .post(`/api/v1/disputes/${disputeId}/approval`)
          .send({ public_response: 'Reviewed' })
          .expect(200),
      )
    const disputes = [
      detail.body.dispute,
      primary.body.dispute,
      forPost.body.disputes[0],
      drafted.body.dispute,
      approved.body.dispute,
    ]
    expect(JSON.stringify(disputes)).not.toContain('is_anonymous')
    return disputes.map(dispute => dispute.staff_context.review.post.created_by_id)
  }

  it('is hidden from platform moderators and shown to administrators', async () => {
    expect(await readAuthors(moderator, author.id, true)).toEqual(Array(5).fill(null))
    expect(await readAuthors(admin, author.id, true)).toEqual(Array(5).fill(author.id))
  })

  it('leaves a named review unchanged', async () => {
    expect(await readAuthors(moderator, author.id, false)).toEqual(Array(5).fill(author.id))
  })

  it('is shown to a moderator who wrote the review', async () => {
    expect(await readAuthors(moderator, moderator.id, true)).toEqual(Array(5).fill(moderator.id))
  })
})
