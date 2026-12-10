import { describe, expect, it, onTestFinished } from 'vitest'
import { buildMonthlyPartitionName } from '@vouchington/postgres/partitions'
import {
  acquireTestModerationTransparencyDateReservation,
  createTestUser,
} from '@voucha/test-helpers'
import {
  readTestMcpCallAuditEventIds,
  seedTestMcpCallAuditMonths,
} from '@voucha/test-helpers/entities/mcp-call-audit'
import { testModerationRetentionWrite } from '@voucha/test-helpers/entities/moderation-retention'
import {
  insertPreservationHoldForTest,
  releasePreservationHoldForTest,
} from '@voucha/test-helpers/entities/user-legal-preservation-holds'
import { createTestUserWithApiKey } from '@voucha/test-helpers/mcp-user-credentials'
import {
  MCP_CALL_AUDIT,
  PARTITION_DROP_POLICIES,
} from '../config-driven/utils/partition-drop-policies.mts'
import { mcpCallAuditDropPolicy } from '../config-driven/utils/resolve-partition-drop-policies.mts'
import type { QueryExecutor } from '../types.mts'
import { guardAndRetireMonthlyPartition } from './guard-and-retire-monthly-partition.mts'
import { cleanupPartitions } from './monthly-partitions.mts'
import {
  getMonthlyPartitionUpperBound,
  getPartitionDropStatusRefusals,
} from './partition-drop-guard.mts'

const now = new Date('2026-10-23T00:00:00.000Z')
const candidate = {
  table: 'ai_usage_records',
  partition: 'ai_usage_records__p_2025_01',
  upperBound: new Date('2025-02-01T00:00:00.000Z'),
}

function recordingTransaction(options: { protectedReplay: boolean }) {
  const statements: string[] = []
  const transaction = (async (statement: string) => {
    statements.push(statement)
    return {
      rows: statement.includes(':aiUsageReplay') && options.protectedReplay ? [{ x: 1 }] : [],
    }
  }) as unknown as QueryExecutor
  return { statements, transaction }
}

const tags = (statements: string[]) =>
  statements.map(statement => statement.match(/\/\* ([^*]+) \*\//)?.[1])

describe('AI usage partition retirement locking', () => {
  const policy = PARTITION_DROP_POLICIES.ai_usage_records

  it('keeps a replay-protected child whole when rebuild is disabled', async () => {
    const { statements, transaction } = recordingTransaction({ protectedReplay: true })

    await expect(guardAndRetireMonthlyPartition(transaction, candidate, policy, now)).resolves.toBe(
      'in-flight',
    )

    expect(tags(statements)).toEqual(['getPartitionDropRefusal:aiUsageReplay'])
  })
})

describe('mcp_call_audit_events partition retirement', () => {
  it('retires a 31-day month within 365 days even after a 1-day daily cleanup delay while keeping newer and held months', async () => {
    const reservation = await acquireTestModerationTransparencyDateReservation()
    const year = reservation.now.getUTCFullYear()
    const retire = (monthStart: Date, referenceDate: Date, days = 333) =>
      cleanupPartitions(referenceDate, {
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
