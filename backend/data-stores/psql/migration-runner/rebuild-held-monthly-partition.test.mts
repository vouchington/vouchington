import { createTestUserWithApiKey } from '@voucha/test-helpers/mcp-user-credentials'
import {
  insertTestMcpCallAuditEventAt,
  readTestMcpCallAuditEventIds,
  seedTestMcpCallAuditMonths,
} from '@voucha/test-helpers/entities/mcp-call-audit'
import { MCP_CALL_AUDIT } from '../config-driven/utils/partition-drop-policies.mts'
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
import { resolveTestRetentionDispute } from '@voucha/test-helpers/entities/moderation-retention'
import { insertTestReviewDispute } from '@voucha/test-helpers/entities/review-disputes'
import {
  createTestReviewDisputeHistoryMonth,
  readTestReviewDisputeHistory,
} from '@voucha/test-helpers/entities/review-dispute-history-retention'
import {
  insertPreservationHoldForTest,
  releasePreservationHoldForTest,
} from '@voucha/test-helpers/entities/user-legal-preservation-holds'
import {
  cleanupPartitionsWithSchedulerPasses,
  retireWithSchedulerPassesOnLockLoss,
} from '@voucha/test-helpers/partition-retirement-passes'
import { reviewDisputeHistoryDropPolicy } from '../config-driven/utils/resolve-partition-drop-policies.mts'
import { guardAndRetireMonthlyPartition } from './guard-and-retire-monthly-partition.mts'
import { getMonthlyPartitionUpperBound } from './partition-drop-guard.mts'

describe('held partition rebuild: review dispute history', () => {
  const table = 'review_dispute_lifecycle_changes'

  async function createDispute(eventDate: Date, resolved = true) {
    const suffix = crypto.randomUUID()
    const [author, claimant] = await Promise.all([createTestUser(), createTestUser()])
    const postId = await insertTestPost({
      title: 'Dispute for held rebuild',
      slug: `held-rebuild-${suffix}`,
      markdown: 'A review whose dispute history is rebuilt around holds.',
      postType: 'review',
      createdById: author.id,
    })
    const topicId = await insertTestTopic({
      name: `Held rebuild ${suffix}`,
      slug: `held-rebuild-${suffix}`,
      createdById: author.id,
    })
    await insertTestPostReview(postId, topicId, 3)
    const disputeId = await insertTestReviewDispute({
      postId,
      topicId,
      disputantUserId: claimant.id,
      createdAt: eventDate,
      lifecycleCreatedAt: eventDate,
    })
    if (resolved) await resolveTestRetentionDispute(disputeId, eventDate)
    return { author, claimant, disputeId, postId }
  }

  async function createFixture() {
    const reservation = await acquireTestModerationTransparencyDateReservation()
    onTestFinished(() => reservation.release())
    const eventDate = reservation.now
    await createTestReviewDisputeHistoryMonth(eventDate)
    const [target, neighbour] = [await createDispute(eventDate), await createDispute(eventDate)]
    const eligibleAt = new Date(Date.UTC(eventDate.getUTCFullYear() + 3, 1, 1))
    const partition = buildMonthlyPartitionName(
      table,
      eventDate.getUTCFullYear(),
      eventDate.getUTCMonth() + 1,
    )
    const run = (maxHeldRows?: number) =>
      cleanupPartitionsWithSchedulerPasses(eligibleAt, {
        feedbackBatchSize: 1,
        reviewDisputeRetentionMonths: 36,
        maxHeldRows,
        target: { table, monthStart: eventDate },
      })
    const kept = await readTestReviewDisputeHistory(target.disputeId)
    return { eventDate, eligibleAt, partition, run, kept, target, neighbour }
  }

  async function retireOnce(
    fixture: Awaited<ReturnType<typeof createFixture>>,
    policy: Parameters<typeof guardAndRetireMonthlyPartition>[2],
    rewrite: (sql: string) => string = sql => sql,
  ) {
    const { partition } = fixture
    const upperBound = getMonthlyPartitionUpperBound(table, partition)
    await using transaction = await beginTransaction()
    const rewriting = ((sql: string, params?: unknown[]) =>
      transaction(rewrite(sql), params)) as typeof transaction
    const outcome = await guardAndRetireMonthlyPartition(
      rewriting,
      { table, partition, upperBound },
      policy,
      fixture.eligibleAt,
      1,
      10,
    )
    await transaction.commit()
    return outcome
  }

  async function expectCompactedThenDropped(
    fixture: Awaited<ReturnType<typeof createFixture>>,
    release: () => Promise<unknown>,
  ) {
    const { run, kept, target, neighbour } = fixture
    expect(kept).toHaveLength(1)
    await expect(run(10)).resolves.toMatchObject({ outcomes: [{ outcome: 'compacted' }] })
    await expect(readTestReviewDisputeHistory(target.disputeId)).resolves.toEqual(kept)
    await expect(readTestReviewDisputeHistory(neighbour.disputeId)).resolves.toEqual([])
    await expect(run(10)).resolves.toMatchObject({
      outcomes: [{ outcome: 'refused', reason: 'legal-hold' }],
    })
    await release()
    await expect(run(10)).resolves.toMatchObject({ outcomes: [{ outcome: 'dropped' }] })
    await expect(readTestReviewDisputeHistory(target.disputeId)).resolves.toEqual([])
  }

  it("keeps a held disputant's rows and rebuilds around them", async () => {
    const fixture = await createFixture()
    const holdId = await insertPreservationHoldForTest(
      fixture.target.claimant.id,
      fixture.target.author.id,
    )
    await expect(
      expectCompactedThenDropped(fixture, () =>
        releasePreservationHoldForTest(holdId, fixture.target.author.id),
      ),
    ).resolves.toBeUndefined()
  })

  it('keeps rows an account hold protects when the account column is the only hold source', async () => {
    const fixture = await createFixture()
    const holdId = await insertPreservationHoldForTest(
      fixture.target.claimant.id,
      fixture.target.author.id,
    )
    // The policy minus its dispute sources: only changed_by_id (the disputant) protects rows.
    const policy = { ...reviewDisputeHistoryDropPolicy(36), reviewDisputeHistory: undefined }
    const retire = () => retireWithSchedulerPassesOnLockLoss(() => retireOnce(fixture, policy))
    await expect(retire()).resolves.toBe('compacted')
    await expect(readTestReviewDisputeHistory(fixture.target.disputeId)).resolves.toEqual(
      fixture.kept,
    )
    await expect(readTestReviewDisputeHistory(fixture.neighbour.disputeId)).resolves.toEqual([])
    await expect(retire()).resolves.toBe('legal-hold')
    await releasePreservationHoldForTest(holdId, fixture.target.author.id)
    await expect(retire()).resolves.toBeNull()
    await expect(readTestReviewDisputeHistory(fixture.target.disputeId)).resolves.toEqual([])
  })

  it("keeps a held post author's disputes though the author changed none of the rows", async () => {
    const fixture = await createFixture()
    const holdId = await insertPreservationHoldForTest(
      fixture.target.author.id,
      fixture.target.claimant.id,
    )
    await expect(
      expectCompactedThenDropped(fixture, () =>
        releasePreservationHoldForTest(holdId, fixture.target.claimant.id),
      ),
    ).resolves.toBeUndefined()
  })

  it.each(['federal_court', 'ccb'] as const)(
    'keeps disputes on a post under a qualifying %s proceeding',
    async proceedingKind => {
      const fixture = await createFixture()
      const copyright = await createReviewDisputeCopyrightHoldFixture(
        fixture.target.postId,
        fixture.target.author.id,
      )
      const endProceeding = await copyright.assessProceeding(proceedingKind)
      await expect(expectCompactedThenDropped(fixture, endProceeding)).resolves.toBeUndefined()
    },
  )

  it('keeps disputes on a post under a copyright case preservation hold', async () => {
    const fixture = await createFixture()
    const copyright = await createReviewDisputeCopyrightHoldFixture(
      fixture.target.postId,
      fixture.target.author.id,
    )
    const release = await copyright.placeCasePreservationHold()
    await expect(expectCompactedThenDropped(fixture, release)).resolves.toBeUndefined()
  })

  it('keeps rows of a dispute still pending while rebuilding around a hold', async () => {
    const fixture = await createFixture()
    const pending = await createDispute(fixture.eventDate, false)
    const pendingRows = await readTestReviewDisputeHistory(pending.disputeId)
    expect(pendingRows).toHaveLength(1)
    const holdId = await insertPreservationHoldForTest(
      fixture.target.claimant.id,
      fixture.target.author.id,
    )
    await expect(fixture.run(10)).resolves.toMatchObject({
      outcomes: [{ outcome: 'compacted' }],
    })
    await expect(readTestReviewDisputeHistory(fixture.target.disputeId)).resolves.toEqual(
      fixture.kept,
    )
    await expect(readTestReviewDisputeHistory(pending.disputeId)).resolves.toEqual(pendingRows)
    await expect(readTestReviewDisputeHistory(fixture.neighbour.disputeId)).resolves.toEqual([])

    await resolveTestRetentionDispute(pending.disputeId, fixture.eventDate)
    await releasePreservationHoldForTest(holdId, fixture.target.author.id)
    await expect(fixture.run(10)).resolves.toMatchObject({ outcomes: [{ outcome: 'dropped' }] })
  })

  it('aborts the rebuild and keeps the old partition when a reinserted row differs', async () => {
    const fixture = await createFixture()
    const holdId = await insertPreservationHoldForTest(
      fixture.target.claimant.id,
      fixture.target.author.id,
    )
    // Stands in for a trigger or default that changes a value while the row count stays equal.
    const rewrite = (sql: string) =>
      sql.includes('rebuildHeldPartition:insertProtected')
        ? sql.replace(
            /SELECT (.*) FROM/s,
            (_, list: string) =>
              `SELECT ${list.replace(/\bmetadata\b/, `'{"rewritten": true}'::jsonb`)} FROM`,
          )
        : sql
    const retire = () =>
      retireWithSchedulerPassesOnLockLoss(() =>
        retireOnce(fixture, reviewDisputeHistoryDropPolicy(36), rewrite),
      )
    await expect(retire()).rejects.toThrow('changed a protected row')
    await expect(readTestReviewDisputeHistory(fixture.target.disputeId)).resolves.toEqual(
      fixture.kept,
    )
    await expect(readTestReviewDisputeHistory(fixture.neighbour.disputeId)).resolves.toHaveLength(1)
    await releasePreservationHoldForTest(holdId, fixture.target.author.id)
  })

  it('keeps the whole partition above the held-row cap', async () => {
    const fixture = await createFixture()
    // The neighbour stays unheld, so the cap is the only thing keeping the rebuild from running.
    const holdId = await insertPreservationHoldForTest(
      fixture.target.claimant.id,
      fixture.target.author.id,
    )
    const cap = fixture.kept.length - 1
    await expect(fixture.run(cap)).resolves.toMatchObject({
      outcomes: [{ reason: 'held-rows-over-cap', maxHeldRows: cap, partition: fixture.partition }],
    })
    await expect(readTestReviewDisputeHistory(fixture.target.disputeId)).resolves.toEqual(
      fixture.kept,
    )
    await expect(readTestReviewDisputeHistory(fixture.neighbour.disputeId)).resolves.toHaveLength(1)
    await expect(fixture.run()).resolves.toMatchObject({
      outcomes: [{ outcome: 'refused', reason: 'legal-hold' }],
    })
    await releasePreservationHoldForTest(holdId, fixture.target.author.id)
    await expect(fixture.run(cap)).resolves.toMatchObject({ outcomes: [{ outcome: 'dropped' }] })
  })
})

describe('held partition rebuild: mcp call audit', () => {
  it("keeps a held account's rows, drops the others, and drops the month once the hold ends", async () => {
    const reservation = await acquireTestModerationTransparencyDateReservation()
    const year = reservation.now.getUTCFullYear()
    const [held, other, placer] = await Promise.all([
      createTestUserWithApiKey(),
      createTestUserWithApiKey(),
      createTestUser(),
    ])
    const { janStart, janId } = await seedTestMcpCallAuditMonths(held.user.id, held.apiKeyId, year)
    await insertTestMcpCallAuditEventAt({
      actorUserId: other.user.id,
      apiKeyId: other.apiKeyId,
      occurredAt: janStart,
    })
    const holdId = await insertPreservationHoldForTest(held.user.id, placer.id)
    const referenceDate = new Date(janStart.getTime() + (31 + 333 + 1) * 86_400_000)
    const run = (maxHeldRows: number) =>
      cleanupPartitionsWithSchedulerPasses(referenceDate, {
        feedbackBatchSize: 1,
        mcpCallAuditRetentionDays: 333,
        maxHeldRows,
        target: { table: MCP_CALL_AUDIT, monthStart: janStart },
      })
    onTestFinished(() => reservation.release())
    await expect(run(10)).resolves.toMatchObject({ outcomes: [{ outcome: 'compacted' }] })
    await expect(readTestMcpCallAuditEventIds(held.user.id)).resolves.toContain(janId)
    await expect(readTestMcpCallAuditEventIds(other.user.id)).resolves.toEqual([])
    await expect(run(10)).resolves.toMatchObject({
      outcomes: [{ outcome: 'refused', reason: 'legal-hold' }],
    })
    await releasePreservationHoldForTest(holdId, placer.id)
    await expect(run(10)).resolves.toMatchObject({ outcomes: [{ outcome: 'dropped' }] })
    await expect(readTestMcpCallAuditEventIds(held.user.id)).resolves.not.toContain(janId)
  })
})
