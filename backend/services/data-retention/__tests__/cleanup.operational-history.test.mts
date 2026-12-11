import { randomInt } from 'node:crypto'
import { createTestUser } from '@voucha/test-helpers'
import { insertAnonymousReferralAttributionForSessionAt } from '@voucha/test-helpers/entities/attributions'
import { insertTestMcpCallAuditEventAt } from '@voucha/test-helpers/entities/mcp-call-audit'
import { createTestUserWithApiKey } from '@voucha/test-helpers/mcp-user-credentials'
import { insertTestReportingSourceDayEventAt } from '@voucha/test-helpers/reporting-source-day-events'
import { rejectNextPostgresTransactionForTest } from '@voucha/test-helpers/injected-failures'
import { runRetentionWithPendingHoldForTest } from '@voucha/test-helpers/preservation-hold-retention-race'
import {
  readRemainingHistoryIds,
  reserveHistoryRetentionFixtureIds,
} from '@voucha/test-helpers/history-retention-reads'
import { v7 as uuidv7 } from 'uuid'
import { describe, expect, it, onTestFinished } from 'vitest'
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
  it('reports a failed history kind after later kinds commit their retirement', async () => {
    const kind = 'reporting_source_day_events'
    const ids = await reserveHistoryRetentionFixtureIds(kind)
    const window = testWindow(370)
    ids.push(await insertTestReportingSourceDayEventAt(window.lowerBoundDate))
    const failure = new Error('Could not start the AI usage history transaction')
    onTestFinished(rejectNextPostgresTransactionForTest(failure))

    await expect(
      runDataRetentionCleanup(
        { batchSize: 1, maxBatches: 3 },
        { families: ['histories'], histories: { kinds: ['ai_usage_records', kind], ...window } },
      ),
    ).rejects.toMatchObject({
      message: 'History retention failed for ai_usage_records',
      cause: failure,
    })
    expect(await readRemainingHistoryIds(kind, ids)).toEqual([])
  })

  it('retires reporting events at the 370-day boundary', async () => {
    const kind = 'reporting_source_day_events'
    const ids = await reserveHistoryRetentionFixtureIds(kind)
    const window = testWindow(370)
    ids.push(await insertTestReportingSourceDayEventAt(window.lowerBoundDate))
    const current = await insertTestReportingSourceDayEventAt(window.cutoff)
    ids.push(current)

    expect((await run(kind, window)).histories[kind].changed).toBe(1)
    expect(await readRemainingHistoryIds(kind, ids)).toEqual([current])
  })

  it('keeps referral attribution until 30 days after its UTC month ends', async () => {
    const kind = 'session_referral_attributions'
    const ids = await reserveHistoryRetentionFixtureIds(kind)
    // Keep the fixture outside the windows used by concurrent growth-metrics reads.
    const cutoff = new Date(Date.UTC(randomInt(1971, 2000), randomInt(0, 12), 1))
    const eligibleAt = new Date(cutoff.getTime() + 30 * DAY_MS)
    const lowerBoundDate = new Date(cutoff.getTime() - 1)
    const upperBoundDate = new Date(cutoff.getTime() + 1)
    const sessionId = uuidv7()
    const user = await createTestUser()
    const previousMonth = await insertAnonymousReferralAttributionForSessionAt(
      sessionId,
      user.id,
      lowerBoundDate,
    )
    ids.push(previousMonth)
    const nextMonth = await insertAnonymousReferralAttributionForSessionAt(
      sessionId,
      user.id,
      cutoff,
    )
    ids.push(nextMonth)

    const justBefore = new Date(eligibleAt.getTime() - 1)
    const window = { now: justBefore, cutoff, lowerBoundDate, upperBoundDate }
    expect((await run(kind, window)).histories[kind].changed).toBe(0)
    expect(await readRemainingHistoryIds(kind, ids)).toEqual([previousMonth, nextMonth])
    expect((await run(kind, { ...window, now: eligibleAt })).histories[kind].changed).toBe(1)
    expect(await readRemainingHistoryIds(kind, ids)).toEqual([nextMonth])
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
    ids.push(await insert(ordinary, window.lowerBoundDate))
    const preserved = await insert(held, window.lowerBoundDate)
    ids.push(preserved)
    const current = await insert(ordinary, window.cutoff)
    ids.push(current)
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
