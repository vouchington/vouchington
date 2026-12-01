import { describe, expect, it, onTestFinished } from 'vitest'
import { buildMonthlyPartitionName } from '@vouchington/postgres/partitions'
import {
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
  readTestReviewDisputeHistory,
} from '@voucha/test-helpers/entities/review-dispute-history-retention'
import {
  insertPreservationHoldForTest,
  releasePreservationHoldForTest,
} from '@voucha/test-helpers/entities/user-legal-preservation-holds'
import { cleanupPartitions } from './monthly-partitions.mts'
import { reviewDisputeHistoryDropPolicy } from '../config-driven/utils/resolve-partition-drop-policies.mts'
import {
  getMonthlyPartitionUpperBound,
  getPartitionDropStatusRefusals,
} from './partition-drop-guard.mts'

const table = 'review_dispute_lifecycle_changes'

async function createDisputeHistoryFixture() {
  const reservation = await acquireTestModerationTransparencyDateReservation()
  onTestFinished(() => reservation.release())
  const eventDate = reservation.now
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
  const history = await readTestReviewDisputeHistory(disputeId)
  return { author, claimant, disputeId, eventDate, history, postId, retire, status }
}

describe('review dispute history partition retirement', () => {
  it('keeps open and held audit rows until the case resolves and the account hold is released', async () => {
    const { author, claimant, disputeId, eventDate, history, retire, status } =
      await createDisputeHistoryFixture()
    expect(history).toHaveLength(1)
    await expect(retire(5)).resolves.toMatchObject({
      outcomes: [{ outcome: 'refused', reason: 'no-declared-retention' }],
    })
    await expect(retire(37)).resolves.toMatchObject({
      outcomes: [{ outcome: 'refused', reason: 'inside-retention' }],
    })
    await expect(status()).resolves.toBe('in-flight')
    await expect(retire()).resolves.toMatchObject({
      outcomes: [{ outcome: 'refused', reason: 'in-flight' }],
    })
    await resolveTestRetentionDispute(disputeId, eventDate)
    await expect(status()).resolves.toBeNull()
    const holdId = await insertPreservationHoldForTest(author.id, claimant.id)
    await expect(retire()).resolves.toMatchObject({
      outcomes: [{ outcome: 'refused', reason: 'legal-hold' }],
    })
    await expect(status()).resolves.toBe('legal-hold')
    await expect(readTestReviewDisputeHistory(disputeId)).resolves.toEqual(history)
    await releasePreservationHoldForTest(holdId, claimant.id)
    await expect(status()).resolves.toBeNull()
    await expect(retire()).resolves.toMatchObject({
      outcomes: [{ outcome: 'dropped' }],
    })
    await expect(readTestReviewDisputeHistory(disputeId)).resolves.toEqual([])
  })

  it.each(['federal_court', 'ccb'] as const)(
    'keeps audit history while a qualifying %s assessment targets the disputed post',
    async proceedingKind => {
      const { author, disputeId, eventDate, history, postId, retire, status } =
        await createDisputeHistoryFixture()
      const copyright = await createReviewDisputeCopyrightHoldFixture(postId, author.id)
      await resolveTestRetentionDispute(disputeId, eventDate)
      const endProceeding = await copyright.assessProceeding(proceedingKind)
      await expect(status()).resolves.toBe('legal-hold')
      await expect(retire()).resolves.toMatchObject({
        outcomes: [{ outcome: 'refused', reason: 'legal-hold' }],
      })
      expect(history).toHaveLength(1)
      await expect(readTestReviewDisputeHistory(disputeId)).resolves.toEqual(history)

      await endProceeding()
      await expect(status()).resolves.toBeNull()
      await expect(retire()).resolves.toMatchObject({ outcomes: [{ outcome: 'dropped' }] })
      await expect(readTestReviewDisputeHistory(disputeId)).resolves.toEqual([])
    },
  )

  it('keeps audit history until the copyright case preservation hold is released', async () => {
    const { author, disputeId, eventDate, history, postId, retire, status } =
      await createDisputeHistoryFixture()
    const copyright = await createReviewDisputeCopyrightHoldFixture(postId, author.id)
    await resolveTestRetentionDispute(disputeId, eventDate)
    await expect(status()).resolves.toBeNull()
    const releaseHold = await copyright.placeCasePreservationHold()

    await expect(status()).resolves.toBe('legal-hold')
    await expect(retire()).resolves.toMatchObject({
      outcomes: [{ outcome: 'refused', reason: 'legal-hold' }],
    })
    expect(history).toHaveLength(1)
    await expect(readTestReviewDisputeHistory(disputeId)).resolves.toEqual(history)

    await releaseHold()
    await expect(status()).resolves.toBeNull()
    await expect(retire()).resolves.toMatchObject({ outcomes: [{ outcome: 'dropped' }] })
    await expect(readTestReviewDisputeHistory(disputeId)).resolves.toEqual([])
  })
})
