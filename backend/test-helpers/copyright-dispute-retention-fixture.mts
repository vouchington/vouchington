import { randomUUID } from 'node:crypto'
import { beginTransaction } from '@data-stores/psql'
import { resolveCopyrightImagePlacement } from '../services/copyright-notices/placement-resolution.mts'
import { insertTestImage, insertTestPostImage } from './entities/images.mts'
import { resolveTestRetentionDispute } from './entities/moderation-retention.mts'
import { insertTestPost, insertTestPostReview } from './entities/posts.mts'
import { readTestReviewDisputeHistory } from './entities/review-dispute-history-retention.mts'
import { insertTestReviewDispute } from './entities/review-disputes.mts'
import { insertTestTopic } from './entities/topics.mts'
import { createTestUser } from './entities/users.mts'
import type { CapturedTestQuery } from './query-capture.mts'
import { collectPlanNodes } from './query-plans.mts'
import { createCopyrightNoticeAggregate } from './services/copyright-notices/create-notice-aggregate.mts'

export async function createCopyrightDisputeFixture(at: Date, noticeCount = 1) {
  const [author, claimant] = await Promise.all([createTestUser(), createTestUser()])
  const suffix = randomUUID()
  const [postId, topicId, imageId] = await Promise.all([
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
    insertTestImage(author.id),
  ])
  await insertTestPostImage({ postId, imageId })
  const target = await resolveCopyrightImagePlacement({
    surfaceKind: 'post-image',
    postId,
    imageId,
    hostedUseUrl: `https://voucha.ai/unused/${suffix}`,
  })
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
      createCopyrightNoticeAggregate({ ...noticeInput, targets: [target] }),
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
  return { noticeId: notices[0]!.id, historyId: retainedId }
}

export async function explainCopyrightDisputeTargetScans(query: CapturedTestQuery) {
  await using transaction = await beginTransaction()
  // Use the indexed production path even when the fixture table is tiny.
  await transaction('/* explainDisputeNoticesIndexOnly */ SET LOCAL enable_seqscan = off')
  await transaction('/* explainDisputeNoticesOrderedReads */ SET LOCAL enable_bitmapscan = off')
  const { rows } = await transaction<{ 'QUERY PLAN': unknown }>(
    `/* explainDisputeNoticeDiscovery */ EXPLAIN (ANALYZE, FORMAT JSON) ${query.text}`,
    query.values,
  )
  return collectPlanNodes(rows[0]?.['QUERY PLAN']).filter(
    node => node['Relation Name'] === 'copyright_notice_targets',
  )
}
