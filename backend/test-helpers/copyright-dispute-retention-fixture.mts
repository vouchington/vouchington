import { randomUUID } from 'node:crypto'
import { resolveCopyrightImagePlacement } from '../services/copyright-notices/placement-resolution.mts'
import { insertTestImage, insertTestPostImage } from './entities/images.mts'
import { resolveTestRetentionDispute } from './entities/moderation-retention.mts'
import { insertTestPost, insertTestPostReview } from './entities/posts.mts'
import { readTestReviewDisputeHistory } from './entities/review-dispute-history-retention.mts'
import { insertTestReviewDispute } from './entities/review-disputes.mts'
import { insertTestTopic } from './entities/topics.mts'
import { createTestUser } from './entities/users.mts'
import { createCopyrightNoticeAggregate } from './services/copyright-notices/create-notice-aggregate.mts'

export async function createCopyrightDisputeFixture(at: Date, noticeCount = 1, placementCount = 1) {
  const [author, claimant] = await Promise.all([createTestUser(), createTestUser()])
  const suffix = randomUUID()
  const [postId, topicId] = await Promise.all([
    insertTestPost({
      title: 'Review with a copyright hold',
      slug: `review-hold-${suffix}`,
      markdown: 'Review dispute copyright hold fixture.',
      postType: 'review',
      createdById: author.id,
    }),
    insertTestTopic({
      name: `Review hold ${suffix}`,
      slug: `review-hold-${suffix}`,
      createdById: author.id,
    }),
  ])
  const targets = await Promise.all(
    Array.from({ length: placementCount }, async () => {
      const imageId = await insertTestImage(author.id)
      await insertTestPostImage({ postId, imageId })
      return resolveCopyrightImagePlacement({
        surfaceKind: 'post-image',
        postId,
        imageId,
        hostedUseUrl: `https://voucha.ai/unused/${suffix}`,
      })
    }),
  )
  const noticeInput = {
    jurisdiction: 'us_dmca',
    receivedAt: at,
    claimantUserId: null,
    claimantDisplayName: 'Test claimant',
    claimantContactCiphertext: `ciphertext-${suffix}`,
    workDescription: `Test work ${suffix}`,
    policyVersion: 'test-v1',
    initialSubmission: { kind: 'notice', sourceKind: 'email', bodyCiphertext: `body-${suffix}` },
  } as const
  const notices = await Promise.all(
    Array.from({ length: noticeCount }, () =>
      createCopyrightNoticeAggregate({ ...noticeInput, targets }),
    ),
  )
  await insertTestPostReview(postId, topicId)
  const disputeId = await insertTestReviewDispute({
    postId,
    topicId,
    disputantUserId: claimant.id,
    createdAt: at,
    lifecycleCreatedAt: at,
  })
  await resolveTestRetentionDispute(disputeId, at)
  const [retainedId] = await readTestReviewDisputeHistory(disputeId)
  if (!retainedId) throw new Error('Expected the dispute fixture to write history')
  return { noticeId: notices[0]?.id, historyId: retainedId }
}
