import { describe, expect, it, onTestFinished } from 'vitest'
import { buildMonthlyPartitionName } from '@vouchington/postgres/partitions'
import {
  beginTransaction,
  createTestUser,
  insertTestPost,
  insertTestPostReview,
  insertTestTopic,
} from '@voucha/test-helpers'
import { createReviewDisputeCopyrightHoldFixture } from '@voucha/test-helpers/services/copyright-notices/review-dispute-holds'
import { acquireTestModerationTransparencyDateReservation } from '@voucha/test-helpers/entities/moderation-transparency-date-reservation'
import {
  resolveTestRetentionDispute,
  testModerationRetentionWrite,
} from '@voucha/test-helpers/entities/moderation-retention'
import { insertTestReviewDispute } from '@voucha/test-helpers/entities/review-disputes'
import {
  createTestReviewDisputeHistoryMonth,
  dropTestReviewDisputeHistoryMonth,
  readTestReviewDisputeHistory,
  testReviewDisputeHistoryMonthExists,
} from '@voucha/test-helpers/entities/review-dispute-history-retention'
import {
  insertPreservationHoldForTest,
  releasePreservationHoldForTest,
} from '@voucha/test-helpers/entities/user-legal-preservation-holds'
import { cleanupPartitions, retireMonthlyPartitionCandidate } from './monthly-partitions.mts'
import { reviewDisputeHistoryDropPolicy } from '../config-driven/utils/resolve-partition-drop-policies.mts'
import {
  getMonthlyPartitionUpperBound,
  getPartitionDropRefusal,
  getPartitionDropStatusRefusals,
} from './partition-drop-guard.mts'

const table = 'review_dispute_lifecycle_changes'

async function createDisputeHistoryFixture() {
  const reservation = await acquireTestModerationTransparencyDateReservation()
  const eventDate = reservation.now
  let monthCreated = false
  onTestFinished(async () => {
    try {
      if (monthCreated) await dropTestReviewDisputeHistoryMonth(eventDate)
    } finally {
      await reservation.release()
    }
  })
  const suffix = crypto.randomUUID()
  const [author, claimant] = await Promise.all([createTestUser(), createTestUser()])
  const postId = await insertTestPost({
    title: 'Owned dispute for audit retention',
    slug: `dispute-audit-${suffix}`,
    markdown: 'A review with a legal preservation hold.',
    postType: 'review',
    createdById: author.id,
  })
  const topicId = await insertTestTopic({
    name: `Dispute audit retention ${suffix}`,
    slug: `dispute-audit-${suffix}`,
    createdById: author.id,
  })
  await insertTestPostReview(postId, topicId, 3)
  await createTestReviewDisputeHistoryMonth(eventDate)
  monthCreated = true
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
  const retire = (months = 36) =>
    cleanupPartitions(eligibleAt, {
      feedbackBatchSize: 1,
      reviewDisputeRetentionMonths: months,
      target: { table, monthStart: eventDate },
    })
  const recheck = () =>
    getPartitionDropRefusal(
      testModerationRetentionWrite,
      candidate,
      reviewDisputeHistoryDropPolicy(36),
      eligibleAt,
    )
  const history = await readTestReviewDisputeHistory(disputeId)
  return { author, claimant, disputeId, eventDate, history, postId, recheck, retire, status }
}

async function expectEligibleMonthToDrop(date: Date): Promise<void> {
  const month = date.getUTCMonth() + 1
  const partition = buildMonthlyPartitionName(table, date.getUTCFullYear(), month)
  const candidate = {
    table,
    partition,
    upperBound: getMonthlyPartitionUpperBound(table, partition),
  }
  const eligibleAt = new Date(Date.UTC(date.getUTCFullYear() + 3, month, 1))
  const begin = async () => {
    const transaction = await beginTransaction()
    try {
      // Fixture creation already excludes autoanalyze on the FK targets until the drop commits.
      await createTestReviewDisputeHistoryMonth(date, transaction)
      return transaction
    } catch (err) {
      await transaction.rollback()
      throw err
    }
  }
  await expect(
    retireMonthlyPartitionCandidate(candidate, eligibleAt, 1, begin, {
      reviewDisputeRetentionMonths: 36,
    }),
  ).resolves.toEqual({ table, partition, outcome: 'dropped' })
  await expect(testReviewDisputeHistoryMonthExists(date)).resolves.toBe(false)
}

describe('review dispute history partition retirement', () => {
  it('finds open and held audit rows ineligible until the case resolves and the account hold is released', async () => {
    const { author, claimant, disputeId, eventDate, history, recheck, retire, status } =
      await createDisputeHistoryFixture()
    expect(history).toHaveLength(1)
    await expect(retire(5)).resolves.toMatchObject({
      outcomes: [{ outcome: 'refused', reason: 'no-declared-retention' }],
    })
    await expect(retire(37)).resolves.toMatchObject({
      outcomes: [{ outcome: 'refused', reason: 'inside-retention' }],
    })
    await expect(status()).resolves.toBe('in-flight')
    await expect(recheck()).resolves.toBe('in-flight')
    await resolveTestRetentionDispute(disputeId, eventDate)
    await expect(status()).resolves.toBeNull()
    const holdId = await insertPreservationHoldForTest(author.id, claimant.id)
    await expect(recheck()).resolves.toBe('legal-hold')
    await expect(status()).resolves.toBe('legal-hold')
    await expect(readTestReviewDisputeHistory(disputeId)).resolves.toEqual(history)
    await releasePreservationHoldForTest(holdId, claimant.id)
    await expect(status()).resolves.toBeNull()
    await expect(recheck()).resolves.toBeNull()
    // Check physical retirement once in another month of the same reserved window.
    await expectEligibleMonthToDrop(new Date(Date.UTC(eventDate.getUTCFullYear(), 1, 15)))
  })

  it.each(['federal_court', 'ccb'] as const)(
    'finds audit history ineligible while a qualifying %s assessment targets the disputed post',
    async proceedingKind => {
      const { author, disputeId, eventDate, history, postId, recheck, status } =
        await createDisputeHistoryFixture()
      const copyright = await createReviewDisputeCopyrightHoldFixture(postId, author.id)
      await resolveTestRetentionDispute(disputeId, eventDate)
      const endProceeding = await copyright.assessProceeding(proceedingKind)
      await expect(status()).resolves.toBe('legal-hold')
      await expect(recheck()).resolves.toBe('legal-hold')
      expect(history).toHaveLength(1)
      await expect(readTestReviewDisputeHistory(disputeId)).resolves.toEqual(history)

      await endProceeding()
      await expect(status()).resolves.toBeNull()
      await expect(recheck()).resolves.toBeNull()
    },
  )

  it('finds audit history ineligible until the copyright case preservation hold is released', async () => {
    const { author, disputeId, eventDate, history, postId, recheck, status } =
      await createDisputeHistoryFixture()
    const copyright = await createReviewDisputeCopyrightHoldFixture(postId, author.id)
    await resolveTestRetentionDispute(disputeId, eventDate)
    await expect(status()).resolves.toBeNull()
    const releaseHold = await copyright.placeCasePreservationHold()

    await expect(status()).resolves.toBe('legal-hold')
    await expect(recheck()).resolves.toBe('legal-hold')
    expect(history).toHaveLength(1)
    await expect(readTestReviewDisputeHistory(disputeId)).resolves.toEqual(history)

    await releaseHold()
    await expect(status()).resolves.toBeNull()
    await expect(recheck()).resolves.toBeNull()
  })
})
