import { randomInt } from 'node:crypto'
import { createTestUser } from '@voucha/test-helpers'
import { insertAnonymousReferralAttributionForSessionAt } from '@voucha/test-helpers/entities/attributions'
import { insertTestMcpCallAuditEventAt } from '@voucha/test-helpers/entities/mcp-call-audit'
import { createTestUserWithApiKey } from '@voucha/test-helpers/mcp-user-credentials'
import { insertTestReportingSourceDayEventAt } from '@voucha/test-helpers/reporting-source-day-events'
import { runRetentionWithPendingHoldForTest } from '@voucha/test-helpers/preservation-hold-retention-race'
import {
  readRemainingHistoryIds,
  reserveHistoryRetentionFixtureIds,
} from '@voucha/test-helpers/history-retention-reads'
import { v7 as uuidv7 } from 'uuid'
import { describe, expect, it } from 'vitest'
import { runDataRetentionCleanup } from '../cleanup.mts'
import type { HistoryKind } from '../cleanup-histories.mts'

const DAY_MS = 86_400_000

function testWindow(days: number) {
  const now = new Date(Date.UTC(randomInt(3000, 9000), 5, 15))
  const cutoff = new Date(now.getTime() - days * DAY_MS)
  return {
    now,
    cutoff,
    lowerBoundDate: new Date(cutoff.getTime() - 1),
    upperBoundDate: new Date(cutoff.getTime() + 1),
  }
}

function run(kind: HistoryKind, window: ReturnType<typeof testWindow>) {
  return runDataRetentionCleanup(
    { batchSize: 1, maxBatches: 3 },
    { families: ['histories'], histories: { kinds: [kind], ...window } },
  )
}

describe('operational history row retirement', () => {
  it.each([
    ['reporting_source_day_events', 370],
    ['session_referral_attributions', 30],
  ] as const)('retires %s at %i days', async (kind, days) => {
    const ids = await reserveHistoryRetentionFixtureIds(kind)
    const window = testWindow(days)
    const sessionId = uuidv7()
    const user = await createTestUser()
    const insert = (at: Date) =>
      kind === 'reporting_source_day_events'
        ? insertTestReportingSourceDayEventAt(at)
        : insertAnonymousReferralAttributionForSessionAt(sessionId, user.id, at)
    const [old, current] = await Promise.all([insert(window.lowerBoundDate), insert(window.cutoff)])
    ids.push(old, current)
    expect((await run(kind, window)).histories[kind].changed).toBe(1)
    expect(await readRemainingHistoryIds(kind, ids)).toEqual([current])
  })

  it('keeps audit rows where an actor hold wins the fence and checks the 333-day boundary', async () => {
    const kind = 'mcp_call_audit_events'
    const ids = await reserveHistoryRetentionFixtureIds(kind)
    const window = testWindow(333)
    const [ordinary, held, staff] = await Promise.all([
      createTestUserWithApiKey(),
      createTestUserWithApiKey(),
      createTestUser({ administrator: true }),
    ])
    const insert = (actor: typeof ordinary, occurredAt: Date) =>
      insertTestMcpCallAuditEventAt({
        actorUserId: actor.user.id,
        apiKeyId: actor.apiKeyId,
        occurredAt,
      })
    const [expired, preserved, current] = await Promise.all([
      insert(ordinary, window.lowerBoundDate),
      insert(held, window.lowerBoundDate),
      insert(ordinary, window.cutoff),
    ])
    ids.push(expired, preserved, current)
    await runRetentionWithPendingHoldForTest(
      staff,
      held.user.id,
      'deleteExpiredMcpCallAuditEvents',
      preserved,
      () => run(kind, window),
    )
    expect(await readRemainingHistoryIds(kind, ids)).toEqual([preserved, current])
  })
})
