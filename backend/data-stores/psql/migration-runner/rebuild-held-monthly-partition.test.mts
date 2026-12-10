import { createTestUserWithApiKey } from '@voucha/test-helpers/mcp-user-credentials'
import {
  insertTestMcpCallAuditEventAt,
  readTestMcpCallAuditEventIds,
  seedTestMcpCallAuditMonths,
} from '@voucha/test-helpers/entities/mcp-call-audit'
import { MCP_CALL_AUDIT } from '../config-driven/utils/partition-drop-policies.mts'
import { describe, expect, it, onTestFinished } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { acquireTestModerationTransparencyDateReservation } from '@voucha/test-helpers/entities/moderation-transparency-date-reservation'
import {
  insertPreservationHoldForTest,
  releasePreservationHoldForTest,
} from '@voucha/test-helpers/entities/user-legal-preservation-holds'
import { cleanupPartitionsWithSchedulerPasses } from '@voucha/test-helpers/partition-retirement-passes'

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
