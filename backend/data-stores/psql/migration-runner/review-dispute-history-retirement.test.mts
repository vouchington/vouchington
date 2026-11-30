import { describe, expect, it, onTestFinished } from 'vitest'
import { buildMonthlyPartitionName } from '@vouchington/postgres/partitions'
import {
  createTestUser,
  insertTestPost,
  insertTestPostReview,
  insertTestTopic,
} from '@voucha/test-helpers'
import { acquireTestModerationTransparencyDateReservation } from '@voucha/test-helpers/entities/moderation-transparency-date-reservation'
import {
  resolveTestRetentionDispute,
  testModerationRetentionWrite,
} from '@voucha/test-helpers/entities/moderation-retention'
import { insertTestReviewDispute } from '@voucha/test-helpers/entities/review-disputes'
import {
  createTestReviewDisputeHistoryMonth,
  readTestReviewDisputeHistory,
} from '@voucha/test-helpers/entities/review-dispute-history-retention'
import {
  insertPreservationHoldForTest,
  releasePreservationHoldForTest,
} from '@voucha/test-helpers/entities/user-legal-preservation-holds'
import { cleanupPartitions } from './monthly-partitions.mts'
import { reviewDisputeHistoryDropPolicy } from '../config-driven/utils/partition-drop-policies.mts'
import {
  getMonthlyPartitionUpperBound,
  getPartitionDropStatusRefusals,
} from './partition-drop-guard.mts'

const table = 'review_dispute_lifecycle_changes'

describe('review dispute history partition retirement', () => {
  it('keeps open and held audit rows until the case resolves and the hold is released', async () => {
    const reservation = await acquireTestModerationTransparencyDateReservation()
    onTestFinished(() => reservation.release())
    const eventDate = reservation.now
    const author = await createTestUser()
    const claimant = await createTestUser()
    const postId = await insertTestPost({
      title: 'Owned dispute for audit retention',
      slug: `dispute-audit-${crypto.randomUUID()}`,
      markdown: 'A review with a legal preservation hold.',
      postType: 'review',
      createdById: author.id,
    })
    const topicId = await insertTestTopic({
      name: 'Dispute audit retention',
      slug: `dispute-audit-${crypto.randomUUID()}`,
      createdById: author.id,
    })
    await insertTestPostReview(postId, topicId, 3)
    await createTestReviewDisputeHistoryMonth(eventDate)
    const disputeId = await insertTestReviewDispute({
      postId,
      topicId,
      disputantUserId: claimant.id,
      createdAt: eventDate,
      lifecycleCreatedAt: eventDate,
    })
    const eligibleAt = new Date(Date.UTC(eventDate.getUTCFullYear() + 3, 1, 1))
    const partition = buildMonthlyPartitionName(
      table,
      eventDate.getUTCFullYear(),
      eventDate.getUTCMonth() + 1,
    )
    const candidate = {
      table,
      partition,
      upperBound: getMonthlyPartitionUpperBound(table, partition),
    }
    const status = async () => {
      const refusals = await getPartitionDropStatusRefusals(
        testModerationRetentionWrite,
        [candidate],
        { [table]: reviewDisputeHistoryDropPolicy(36) },
        eligibleAt,
        1,
      )
      return refusals.get(partition)
    }
    const retire = (date: Date, months = 36) =>
      cleanupPartitions(date, {
        feedbackBatchSize: 1,
        reviewDisputeRetentionMonths: months,
        target: { table, monthStart: eventDate },
      })
    const history = await readTestReviewDisputeHistory(disputeId)
    expect(history).toHaveLength(1)
    await expect(retire(eligibleAt, 5)).resolves.toMatchObject({
      outcomes: [{ outcome: 'refused', reason: 'no-declared-retention' }],
    })
    await expect(retire(eligibleAt, 37)).resolves.toMatchObject({
      outcomes: [{ outcome: 'refused', reason: 'inside-retention' }],
    })
    await expect(status()).resolves.toBe('in-flight')
    await expect(retire(eligibleAt)).resolves.toMatchObject({
      outcomes: [{ outcome: 'refused', reason: 'in-flight' }],
    })
    await resolveTestRetentionDispute(disputeId, eventDate)
    await expect(status()).resolves.toBeNull()
    const holdId = await insertPreservationHoldForTest(author.id, claimant.id)
    await expect(retire(eligibleAt)).resolves.toMatchObject({
      outcomes: [{ outcome: 'refused', reason: 'legal-hold' }],
    })
    await expect(status()).resolves.toBe('legal-hold')
    await expect(readTestReviewDisputeHistory(disputeId)).resolves.toEqual(history)
    await releasePreservationHoldForTest(holdId, claimant.id)
    await expect(status()).resolves.toBeNull()
    await expect(retire(eligibleAt)).resolves.toMatchObject({
      outcomes: [{ outcome: 'dropped' }],
    })
    await expect(readTestReviewDisputeHistory(disputeId)).resolves.toEqual([])
  })
})
