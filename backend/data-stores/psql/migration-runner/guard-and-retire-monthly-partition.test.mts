import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished } from 'vitest'
import { buildMonthlyPartitionName } from '@vouchington/postgres/partitions'
import {
  acquireTestModerationTransparencyDateReservation,
  beginTransaction,
  createTestUser,
  getTestReleasedModerationTransparencyRollupCount,
  insertTestPostClearanceChange,
  insertTestReleasedModerationTransparencyRollupRow,
} from '@voucha/test-helpers'
import { lockClearancePartitionRetirementTablesForTest } from '@voucha/test-helpers/data-stores/psql/partition-drop-guard'
import {
  readTestMcpCallAuditEventIds,
  seedTestMcpCallAuditMonths,
} from '@voucha/test-helpers/entities/mcp-call-audit'
import { testModerationRetentionWrite } from '@voucha/test-helpers/entities/moderation-retention'
import { insertTestPost } from '@voucha/test-helpers/entities/posts'
import {
  insertPreservationHoldForTest,
  releasePreservationHoldForTest,
} from '@voucha/test-helpers/entities/user-legal-preservation-holds'
import { createTestUserWithApiKey } from '@voucha/test-helpers/mcp-user-credentials'
import {
  createTestClearancePartitionFeedbackRace,
  getTestClearancePartitionState,
  readTestClearanceFeedbackIds,
  recordFeedbackDuringClearancePartitionCreation,
} from '@voucha/test-helpers/clearance-partition-feedback-race'
import { updatePostWhileCheckingClearancePartition } from '@voucha/test-helpers/operator-partition-creation-race'
import {
  MCP_CALL_AUDIT,
  PARTITION_DROP_POLICIES,
} from '../config-driven/utils/partition-drop-policies.mts'
import { mcpCallAuditDropPolicy } from '../config-driven/utils/resolve-partition-drop-policies.mts'
import type { QueryExecutor } from '../types.mts'
import { guardAndRetireMonthlyPartition } from './guard-and-retire-monthly-partition.mts'
import { createPostClearancePartitions } from './create-post-clearance-partitions.mts'
import { cleanupPartitions, retireMonthlyPartitionCandidate } from './monthly-partitions.mts'
import {
  getMonthlyPartitionUpperBound,
  getPartitionDropStatusRefusals,
} from './partition-drop-guard.mts'

type PartitionDropOutcome = Awaited<ReturnType<typeof retireMonthlyPartitionCandidate>>

const now = new Date('2026-10-23T00:00:00.000Z')
const candidate = {
  table: 'ai_usage_records',
  partition: 'ai_usage_records__p_2025_01',
  upperBound: new Date('2025-02-01T00:00:00.000Z'),
}

function recordingTransaction(options: { nonEmpty: boolean }) {
  const statements: string[] = []
  const transaction = (async (statement: string) => {
    statements.push(statement)
    return { rows: statement.includes('probeNonEmpty') && options.nonEmpty ? [{ x: 1 }] : [] }
  }) as unknown as QueryExecutor
  return { statements, transaction }
}

const tags = (statements: string[]) =>
  statements.map(statement => statement.match(/\/\* ([^*]+) \*\//)?.[1])

describe('AI usage partition retirement locking', () => {
  const policy = PARTITION_DROP_POLICIES.ai_usage_records

  it('probes a non-empty child without taking any lock', async () => {
    const { statements, transaction } = recordingTransaction({ nonEmpty: true })

    await expect(
      guardAndRetireMonthlyPartition(transaction, candidate, policy, now, 1),
    ).resolves.toBe('in-flight')

    expect(tags(statements)).toEqual(['cleanupPartitions:probeNonEmpty'])
    expect(statements.some(statement => /LOCK TABLE|SET LOCAL/.test(statement))).toBe(false)
  })

  it('locks referenced tables, then the parent and child, all without waiting', async () => {
    const { statements, transaction } = recordingTransaction({ nonEmpty: false })

    await expect(
      guardAndRetireMonthlyPartition(transaction, candidate, policy, now, 1),
    ).resolves.toBe(null)

    expect(tags(statements).slice(0, 5)).toEqual([
      'cleanupPartitions:probeNonEmpty',
      'cleanupPartitions:lockReference',
      'cleanupPartitions:lockParent',
      'cleanupPartitions:lockCandidate',
      'getPartitionDropRefusal:nonempty',
    ])
    const references = statements.find(statement => statement.includes('lockReference'))!
    for (const table of policy!.retirementReferenceTables!) expect(references).toContain(table)
    const locks = statements.filter(statement => statement.includes('LOCK TABLE'))
    expect(locks.every(statement => statement.includes('NOWAIT'))).toBe(true)
  })
})

const TABLE = 'post_clearance_changes'
const METRIC = 'automated_moderation'
const CATEGORY = 'post_clearance_reject'
// Public release requires this many rows.
const PUBLIC_RELEASE_COUNT = 20
describe('createPostClearancePartitions', () => {
  it('commits clearance partition creation alongside moderation training feedback', async () => {
    const fixture = await createTestClearancePartitionFeedbackRace()
    const ensurePartition = () =>
      createPostClearancePartitions({ pastMonths: 0, futureMonths: 0 }, fixture.occurredAt)
    const ids = await recordFeedbackDuringClearancePartitionCreation(fixture, ensurePartition)
    await expect(
      updatePostWhileCheckingClearancePartition(fixture.postId, ensurePartition),
    ).resolves.toBe('Post edited during clearance partition check')
    expect(await getTestClearancePartitionState(fixture.partition)).toBe('attached')
    expect((await readTestClearanceFeedbackIds(ids)).toSorted()).toEqual(ids.toSorted())
  })
})

describe('guardAndRetireMonthlyPartition', () => {
  it('keeps a released moderation transparency cohort when its clearance month is dropped', async () => {
    const reservation = await acquireTestModerationTransparencyDateReservation()
    onTestFinished(() => reservation.release())
    const occurredAt = reservation.now
    const year = occurredAt.getUTCFullYear()
    const month = occurredAt.getUTCMonth() + 1
    const partition = buildMonthlyPartitionName(TABLE, year, month)
    // One owned child. A catalog sweep at this reference date would also retire live months.
    const partitionConfig = { pastMonths: 0, futureMonths: 0 }
    await createPostClearancePartitions(partitionConfig, occurredAt)
    await createPostClearancePartitions(partitionConfig, occurredAt)

    const author = await createTestUser()
    const postId = await insertTestPost({
      title: 'Clearance history retirement',
      slug: `clearance-retirement-${randomUUID()}`,
      markdown: 'Owned post for a dropped clearance month.',
      createdById: author.id,
      communityId: null,
      clearanceStatus: 'pending',
    })
    await Promise.all(
      Array.from({ length: PUBLIC_RELEASE_COUNT }, (_, sequence) =>
        insertTestPostClearanceChange({
          postId,
          status: 'rejected',
          moderationTransparencyCategories: [CATEGORY],
          occurredAt,
          occurredAtSequence: sequence,
        }),
      ),
    )

    await expect(releasedCount(occurredAt)).resolves.toBeUndefined()
    await insertTestReleasedModerationTransparencyRollupRow({
      occurredAt,
      metric: METRIC,
      category: CATEGORY,
      count: PUBLIC_RELEASE_COUNT,
    })
    await expect(releasedCount(occurredAt)).resolves.toBe(PUBLIC_RELEASE_COUNT)

    const upperBound = getMonthlyPartitionUpperBound(TABLE, partition)
    const minimumMonths = PARTITION_DROP_POLICIES[TABLE]?.minimumRetentionMonths
    if (!upperBound || minimumMonths == null) {
      throw new Error('Clearance history partition has no calendar retention bound')
    }
    const referenceDate = new Date(
      Date.UTC(upperBound.getUTCFullYear(), upperBound.getUTCMonth() + minimumMonths, 15),
    )
    // The hook waits for the production locks, so the path's NOWAIT locks are already held.
    // Waiting for several shared tables while holding the first deadlocks with any writer that
    // enters them in the other order, and no order suits every writer. The vitest project that
    // owns this file runs it after the parallel projects finish, so no writer is active.
    const outcome = await retireOwnedClearancePartition(partition, upperBound, referenceDate)
    expect(outcome).toEqual({ table: TABLE, partition, outcome: 'dropped' })

    await expect(releasedCount(occurredAt)).resolves.toBe(PUBLIC_RELEASE_COUNT)
  })
})

function retireOwnedClearancePartition(
  partition: string,
  upperBound: Date,
  referenceDate: Date,
): Promise<PartitionDropOutcome> {
  const referenceTables = PARTITION_DROP_POLICIES[TABLE]?.retirementReferenceTables ?? []
  // Lock order is irrelevant while the file runs alone; posts first keeps the order stable.
  const orderedReferences = [
    ...referenceTables.filter(table => table === 'posts'),
    ...referenceTables.filter(table => table !== 'posts'),
  ]
  return retireMonthlyPartitionCandidate(
    { table: TABLE, partition, upperBound },
    referenceDate,
    1,
    async () => {
      const transaction = await beginTransaction()
      try {
        await lockClearancePartitionRetirementTablesForTest(transaction, {
          referenceTables: orderedReferences,
          parent: TABLE,
          child: partition,
        })
      } catch (err) {
        await transaction.rollback()
        throw err
      }
      return transaction
    },
  )
}

function releasedCount(occurredAt: Date): Promise<number | undefined> {
  return getTestReleasedModerationTransparencyRollupCount({
    occurredAt,
    metric: METRIC,
    category: CATEGORY,
  })
}

describe('mcp_call_audit_events partition retirement', () => {
  it('retires a 31-day month within 365 days even after a 1-day daily cleanup delay while keeping newer and held months', async () => {
    const reservation = await acquireTestModerationTransparencyDateReservation()
    const year = reservation.now.getUTCFullYear()
    const retire = (monthStart: Date, referenceDate: Date, days = 333) =>
      cleanupPartitions(referenceDate, {
        feedbackBatchSize: 1,
        mcpCallAuditRetentionDays: days,
        target: { table: MCP_CALL_AUDIT, monthStart },
      })
    const [{ user: actor, apiKeyId }, placer] = await Promise.all([
      createTestUserWithApiKey(),
      createTestUser(),
    ])
    const { janStart, febStart, janId, febId } = await seedTestMcpCallAuditMonths(
      actor.id,
      apiKeyId,
      year,
    )
    let activeHold: { holdId: string; placerId: string } | undefined
    onTestFinished(async () => {
      if (activeHold) await releasePreservationHoldForTest(activeHold.holdId, activeHold.placerId)
      const cleanupAt = new Date(Date.UTC(year + 2, 0, 1))
      await retire(janStart, cleanupAt)
      await retire(febStart, cleanupAt)
      await reservation.release()
    })
    // 31-day Jan month + 333-day window = day 364 eligibility; +1 day daily cleanup cadence <= 365 days.
    const eligibleAt = new Date(janStart.getTime() + (31 + 333) * 86_400_000)
    const afterDailyCadence = new Date(eligibleAt.getTime() + 86_400_000)
    expect(afterDailyCadence.getTime() - janStart.getTime()).toBeLessThanOrEqual(365 * 86_400_000)
    const janPartition = buildMonthlyPartitionName(MCP_CALL_AUDIT, year, 1)
    const febPartition = buildMonthlyPartitionName(MCP_CALL_AUDIT, year, 2)
    const statusAt = (referenceDate: Date) =>
      getPartitionDropStatusRefusals(
        testModerationRetentionWrite,
        [janPartition, febPartition].map(partition => ({
          table: MCP_CALL_AUDIT,
          partition,
          upperBound: getMonthlyPartitionUpperBound(MCP_CALL_AUDIT, partition),
        })),
        { [MCP_CALL_AUDIT]: mcpCallAuditDropPolicy(333) },
        referenceDate,
        2,
      )

    await expect(retire(janStart, new Date(eligibleAt.getTime() - 1))).resolves.toMatchObject({
      outcomes: [{ outcome: 'refused', reason: 'inside-retention' }],
    })
    for (const invalidDays of [89, 334]) {
      await expect(retire(janStart, eligibleAt, invalidDays)).resolves.toMatchObject({
        outcomes: [{ outcome: 'refused', reason: 'no-declared-retention' }],
      })
    }

    const holdId = await insertPreservationHoldForTest(actor.id, placer.id)
    activeHold = { holdId, placerId: placer.id }
    const heldStatuses = await statusAt(afterDailyCadence)
    expect(heldStatuses.get(janPartition)).toBe('legal-hold')
    expect(heldStatuses.get(febPartition)).toBe('inside-retention')
    await expect(retire(janStart, afterDailyCadence)).resolves.toMatchObject({
      outcomes: [{ outcome: 'refused', reason: 'legal-hold' }],
    })
    await expect(readTestMcpCallAuditEventIds(actor.id)).resolves.toEqual([janId, febId])

    await releasePreservationHoldForTest(holdId, placer.id)
    activeHold = undefined
    const releasedStatuses = await statusAt(afterDailyCadence)
    expect(releasedStatuses.get(janPartition)).toBeNull()
    expect(releasedStatuses.get(febPartition)).toBe('inside-retention')
    await expect(retire(janStart, afterDailyCadence)).resolves.toMatchObject({
      outcomes: [{ outcome: 'dropped' }],
    })
    await expect(retire(febStart, afterDailyCadence)).resolves.toMatchObject({
      outcomes: [{ outcome: 'refused', reason: 'inside-retention' }],
    })
    await expect(readTestMcpCallAuditEventIds(actor.id)).resolves.toEqual([febId])
  })
})
