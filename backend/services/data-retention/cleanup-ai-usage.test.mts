import { describe, expect, it, onTestFinished } from 'vitest'
import {
  acquireTestAiUsageDateReservation,
  createTestUser,
  insertTestAiUsageRecord,
  insertTestCommunity,
} from '@voucha/test-helpers'
import {
  cleanupTestAiUsageRollups,
  readTestAiUsageRollups,
} from '@voucha/test-helpers/entities/ai-usage-rollups'
import {
  readRemainingHistoryIds,
  reserveHistoryRetentionFixtureIds,
} from '@voucha/test-helpers/history-retention-reads'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { runDataRetentionCleanup } from './cleanup.mts'
import { dataRetentionConfig } from './config.mts'

const DAY_MS = 86_400_000

describe('AI usage row retention', () => {
  it('folds only deleted rows, retaining the exact age boundary', async () => {
    const kind = 'ai_usage_records'
    const ids = await reserveHistoryRetentionFixtureIds(kind)
    const reservation = await acquireTestAiUsageDateReservation()
    onTestFinished(() => reservation.release())
    const cutoff = new Date(`${reservation.day}T12:00:00.000Z`)
    const older = new Date(cutoff.getTime() - 1)
    const now = new Date(cutoff.getTime() + 180 * DAY_MS)
    const user = await createTestUser()
    const community = await insertTestCommunity({ createdById: user.id })
    const insertUsage = async (at: Date, costMicrounits: number, agentSlug = 'eval') => {
      const id = await insertTestAiUsageRecord(reservation, {
        offsetMs: at.getTime() - Date.parse(reservation.day),
        communityId: community.id,
        costMicrounits,
        agentSlug,
      })
      ids.push(id)
      return id
    }
    await insertUsage(older, 11)
    await insertUsage(older, 100, 'eval-byo')
    const current = await insertUsage(cutoff, 21)
    const month = `${reservation.day.slice(0, 7)}-01`
    const before = await readTestAiUsageRollups(community.id, month)
    onTestFinished(() =>
      cleanupTestAiUsageRollups(community.id, month, before.globalCurrency !== null),
    )
    const run = (at: Date) =>
      runDataRetentionCleanup(
        { batchSize: 1, maxBatches: 3 },
        {
          families: ['histories'],
          histories: {
            kinds: [kind],
            now: at,
            lowerBoundDate: older,
            upperBoundDate: new Date(cutoff.getTime() + 1),
          },
        },
      )

    await dataRetentionConfig.waitForInitialization()
    const restore = overrideDynamicConfigFieldsForTest(dataRetentionConfig, {
      ai_usage_raw_retention_days: 365,
    })
    try {
      expect((await run(now)).histories[kind].changed).toBe(0)
      expect(await readTestAiUsageRollups(community.id, month)).toEqual(before)
    } finally {
      restore()
    }

    expect((await run(now)).histories[kind].changed).toBe(2)
    expect(await readRemainingHistoryIds(kind, ids)).toEqual([current])
    const folded = await readTestAiUsageRollups(community.id, month)
    expect(folded.communityCalls).toBe('1')
    expect(folded.communityCost).toBe('11')
    expect(BigInt(folded.globalCalls) - BigInt(before.globalCalls)).toBe(1n)
    expect(BigInt(folded.globalCost) - BigInt(before.globalCost)).toBe(11n)
    expect((await run(now)).histories[kind].changed).toBe(0)
    expect(await readTestAiUsageRollups(community.id, month)).toEqual(folded)

    expect((await run(new Date(now.getTime() + 90 * DAY_MS + 1))).histories[kind].changed).toBe(1)
    const complete = await readTestAiUsageRollups(community.id, month)
    expect(complete.communityCalls).toBe('2')
    expect(complete.communityCost).toBe('32')
    expect(BigInt(complete.globalCost) - BigInt(before.globalCost)).toBe(32n)
  })
})
