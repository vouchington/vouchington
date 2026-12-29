import { expect } from 'vitest'
import { createTestUser, insertTestTopic, insertTestPost, insertTestPostReview } from './index.mts'
import { createTopicClaim } from '../services/topic-claims/create.mts'
import { adminVerifyTopicClaim } from '../services/topic-claims/admin-verify.mts'
import { parseCreateReviewDisputeInput } from '../services/review-disputes/parse.mts'
import { createReviewDispute } from '../services/review-disputes/create.mts'

export async function makeDisputeFixture(staffId: string) {
  const [creator, claimant, reviewer] = await Promise.all([
    createTestUser(),
    createTestUser(),
    createTestUser(),
  ])
  const topicId = await insertTestTopic({
    name: `Resolution Topic ${crypto.randomUUID().slice(0, 8)}`,
    slug: `resolution-topic-${crypto.randomUUID().slice(0, 8)}`,
    createdById: creator.id,
  })
  const { claim } = await createTopicClaim(claimant.id, {
    topicId,
    claimedRole: 'Issuer',
    evidence: '',
  })
  await adminVerifyTopicClaim(staffId, claim.id)
  const postId = await insertTestPost({
    title: `Resolution Review ${crypto.randomUUID().slice(0, 8)}`,
    slug: `resolution-review-${crypto.randomUUID().slice(0, 8)}`,
    createdById: reviewer.id,
    markdown: 'Review for resolution test.',
    postType: 'review',
  })
  await insertTestPostReview(postId, topicId, 1)
  const input = parseCreateReviewDisputeInput({
    post_id: postId,
    reason: 'defamatory',
    claim_text: `Resolution test ${crypto.randomUUID()}`,
  })
  const { dispute } = await createReviewDispute(claimant, input)
  return { dispute, postId, claimant, reviewer }
}

export function expectEnrichedStaffContext(dispute: Record<string, unknown>): void {
  expect(dispute).toMatchObject({
    staff_context: {
      disputant: {
        id: expect.any(String),
        username: expect.any(String),
        verified_display_name: null,
        profile_image_id: null,
      },
      review: {
        post: {
          id: expect.any(String),
          title: expect.any(String),
          slug: expect.any(String),
          markdown_preview: expect.any(String),
          created_by_id: expect.any(String),
          created_at: expect.any(String),
        },
        topic: {
          id: expect.any(String),
          name: expect.any(String),
          slug: expect.any(String),
          topic_type: expect.any(String),
        },
        rating: expect.any(Number),
      },
    },
  })
}
