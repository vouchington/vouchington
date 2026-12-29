import { makeDisputeFixture } from './dispute-resolution.mts'
import { deliverReviewDisputeForTest } from './dispute-delivery.mts'
import { resolveReviewDisputeAnnotate } from '../services/review-disputes/resolve.mts'

export async function makeAnnotatedPostFixture(staffId: string) {
  const { dispute, postId, reviewer } = await makeDisputeFixture(staffId)
  await deliverReviewDisputeForTest(staffId, dispute.id)
  const resolved = await resolveReviewDisputeAnnotate(staffId, dispute.id, 'staff_or_user')
  return { postId, disputeId: dispute.id, dispute: resolved, reviewer }
}
