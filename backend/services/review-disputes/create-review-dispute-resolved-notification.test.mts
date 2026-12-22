import { createRequest } from '@voucha/test-helpers/api/server'
import { deliverReviewDisputeForTest } from '@voucha/test-helpers/dispute-delivery'
import { resolveReviewDisputeRemove, resolveReviewDisputeAnnotate } from './resolve.mts'
import {
  createTestUser,
  insertTestPost,
  insertTestPostReview,
  insertTestTopic,
} from '@voucha/test-helpers'
import { adminVerifyTopicClaim } from '@services/topic-claims/admin-verify'
import { createTopicClaim } from '@services/topic-claims/create'
import { createReviewDisputeResolvedNotification } from '@services/notifications/create-review-dispute-resolved-notification'
import { listNotifications } from '@services/notifications/list'
import { describe, expect, it } from 'vitest'
import { createReviewDispute } from './create.mts'
import { parseCreateReviewDisputeInput } from './parse.mts'

describe('createReviewDisputeResolvedNotification', () => {
  it('creates one notification linked to the review dispute', async () => {
    const { claimant, disputeId } = await createReviewDisputeFixture()

    await createReviewDisputeResolvedNotification(claimant.id, disputeId)

    const notifications = await listNotifications(claimant.id)
    const notification = Object.values(notifications.notifications).find(
      item => item.review_dispute_id === disputeId,
    )
    expect(notification).toEqual(
      expect.objectContaining({
        entity_type: 'review_dispute',
        review_dispute_id: disputeId,
        kind: 'review_dispute_resolved',
        target_path: '/my/disputes',
      }),
    )
  })

  it('links the author to the platform removal they can appeal', async () => {
    const { staff, reviewer, postId, disputeId } = await createReviewDisputeFixture()
    await deliverReviewDisputeForTest(staff.id, disputeId)
    const request = createRequest()
    await request.authenticateAs(reviewer)
    await resolveReviewDisputeRemove(staff.id, disputeId, 'staff_or_user')
    const response = await request.get('/api/v1/my/removed-posts?include_platform=true').expect(200)
    expect(response.body.removed_posts).toContainEqual(
      expect.objectContaining({ post_id: postId, post_removal_kind: 'platform' }),
    )
    await authorNotice(reviewer.id, disputeId).toMatchObject({
      kind: 'review_actioned_removed',
      target_path: '/my/removed-posts',
    })
  })

  it('links the author to the annotated review', async () => {
    const { staff, reviewer, postId, disputeId } = await createReviewDisputeFixture()
    await deliverReviewDisputeForTest(staff.id, disputeId)
    const request = createRequest()
    await request.authenticateAs(reviewer)
    await resolveReviewDisputeAnnotate(
      staff.id,
      disputeId,
      'Corrected fee details.',
      'staff_or_user',
    )
    const response = await request.get(`/api/v1/posts/${postId}`).expect(200)
    expect(response.body.post.id).toBe(postId)
    await authorNotice(reviewer.id, disputeId).toMatchObject({
      kind: 'review_actioned_note',
      target_path: `/review/${postId}`,
    })
  })

  function authorNotice(userId: string, disputeId: string) {
    return expect.poll(async () => {
      const result = await listNotifications(userId)
      return Object.values(result.notifications).find(item => item.review_dispute_id === disputeId)
    })
  }

  async function createReviewDisputeFixture() {
    const staff = await createTestUser()
    const claimant = await createTestUser()
    const topicCreator = await createTestUser()
    const reviewer = await createTestUser()
    const suffix = crypto.randomUUID().slice(0, 8)
    const topicId = await insertTestTopic({
      name: `Notification Dispute ${suffix}`,
      slug: `notification-dispute-${suffix}`,
      createdById: topicCreator.id,
    })
    const { claim } = await createTopicClaim(claimant.id, {
      topicId,
      claimedRole: 'Issuer',
      evidence: '',
    })
    await adminVerifyTopicClaim(staff.id, claim.id)

    const postId = await insertTestPost({
      title: `Notification Dispute Post ${suffix}`,
      slug: `notification-dispute-post-${suffix}`,
      createdById: reviewer.id,
      markdown: 'Review body',
      postType: 'review',
    })
    await insertTestPostReview(postId, topicId, 3)
    const input = parseCreateReviewDisputeInput({
      post_id: postId,
      reason: 'other',
      claim_text: `Notification dispute ${suffix}`,
    })
    const { dispute } = await createReviewDispute(claimant, input)
    return { staff, reviewer, postId, claimant, disputeId: dispute.id }
  }
})
