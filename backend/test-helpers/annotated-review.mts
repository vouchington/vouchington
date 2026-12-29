import { deliverReviewDisputeForTest } from './dispute-delivery.mts'
import { createTestUser, insertTestTopic, insertTestPost, insertTestPostReview } from './index.mts'
import { createTopicClaim } from '../services/topic-claims/create.mts'
import { adminVerifyTopicClaim } from '../services/topic-claims/admin-verify.mts'
import { parseCreateReviewDisputeInput } from '../services/review-disputes/parse.mts'
import { createReviewDispute } from '../services/review-disputes/create.mts'
import { resolveReviewDisputeAnnotate } from '../services/review-disputes/resolve.mts'

export async function makeAnnotatedPostFixture(staffId: string) {
  const creator = await createTestUser()
  const claimant = await createTestUser()
  const topicId = await insertTestTopic({
    name: `Annotations Topic ${crypto.randomUUID().slice(0, 8)}`,
    slug: `annotations-topic-${crypto.randomUUID().slice(0, 8)}`,
    createdById: creator.id,
  })
  const { claim } = await createTopicClaim(claimant.id, {
    topicId,
    claimedRole: 'Issuer',
    evidence: '',
  })
  await adminVerifyTopicClaim(staffId, claim.id)
  const reviewer = await createTestUser()
  const postId = await insertTestPost({
    title: `Annotations Review ${crypto.randomUUID().slice(0, 8)}`,
    slug: `annotations-review-${crypto.randomUUID().slice(0, 8)}`,
    createdById: reviewer.id,
    markdown: 'Review for annotation test.',
    postType: 'review',
  })
  await insertTestPostReview(postId, topicId, 2)
  const input = parseCreateReviewDisputeInput({
    post_id: postId,
    reason: 'factually_inaccurate',
    claim_text: `Annotation API test ${crypto.randomUUID()}`,
  })
  const { dispute } = await createReviewDispute(claimant, input)
  await deliverReviewDisputeForTest(staffId, dispute.id)
  const resolved = await resolveReviewDisputeAnnotate(staffId, dispute.id, 'staff_or_user')
  return { postId, disputeId: dispute.id, dispute: resolved, reviewer }
}
