import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import {
  createTestUser,
  createTestTopic,
  insertTestTopic,
  insertTestReview,
  insertTestReviewDispute,
  insertTestTopicClaim,
} from '../../backend/test-helpers/index.mts'
import { SEEDED_IDS } from '../../integration-tests/web/helpers/constants.mts'

export async function seedPendingReviewDispute() {
  // Seed a deterministic pending dispute for the staff-queue tests
  const reviewer = requireTestValue(await createTestUser(), 'Failed to create reviewer')
  const topicId = SEEDED_IDS.topic
  const disputedReviewTitle = `Disputed Playwright review ${randomSuffix()}`
  const disputedReviewId = await insertTestReview({
    userId: reviewer.id,
    topicRatings: [{ topicId, rating: 4 }],
    title: disputedReviewTitle,
    markdown: 'Deterministic review content for the dispute detail assertion.',
  })
  const disputeId = await insertTestReviewDispute({
    postId: disputedReviewId,
    topicId,
    disputantUserId: reviewer.id,
  })

  return { reviewer, disputeId, disputedReviewId, disputedReviewTitle }
}

export async function seedReviewDispute() {
  const { reviewer, disputedReviewId, disputedReviewTitle } = await seedPendingReviewDispute()
  const suffix = randomSuffix()
  const claimFormTopicSlug = `claim-form-test-${suffix}`
  await insertTestTopic({
    name: `Claim form test topic ${suffix}`,
    slug: claimFormTopicSlug,
    createdById: reviewer.id,
  })
  const manualClaimTopicSlug = `manual-claim-test-${suffix}`
  const manualClaimTopicId = await insertTestTopic({
    name: `Manual claim test topic ${suffix}`,
    slug: manualClaimTopicSlug,
    createdById: reviewer.id,
  })
  await insertTestTopicClaim({
    topicId: manualClaimTopicId,
    claimantUserId: reviewer.id,
    submittedAt: null,
  })
  const verificationTopicSlug = `claim-verification-test-${suffix}`
  // One worker can run this hook more than once, so text made at module level would repeat.
  const verificationClaimEvidence = `Deterministic Playwright topic claim ${suffix}`
  const verificationTopic = await createTestTopic({
    user: reviewer,
    name: `Claim verification test topic ${suffix}`,
    slug: verificationTopicSlug,
    hostname: `claim-verification-${suffix}.voucha.ai`,
  })
  const verificationClaimId = await insertTestTopicClaim({
    topicId: verificationTopic.id,
    claimantUserId: reviewer.id,
    claimedRole: 'Owner',
    evidence: verificationClaimEvidence,
  })
  return {
    reviewerId: reviewer.id,
    disputedReviewTitle,
    disputedReviewId,
    claimFormTopicSlug,
    manualClaimTopicSlug,
    verificationTopicSlug,
    verificationClaimEvidence,
    verificationClaimId,
  }
}
