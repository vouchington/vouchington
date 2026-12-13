import { randomInt } from 'node:crypto'
import { describe, expect, it, onTestFinished } from 'vitest'
import { v7 as uuidv7 } from 'uuid'
import { createTestUser, insertTestAiUsageRecord, insertTestCommunity } from '@voucha/test-helpers'
import {
  cleanupTestAiUsageRollups,
  insertTestAiUsageResponseKey,
  readTestAiUsageResponseKey,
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
  it('folds only deleted rows, retaining fresh replay keys and the exact age boundary', async () => {
    const kind = 'ai_usage_records'
    const ids = await reserveHistoryRetentionFixtureIds(kind)
    const year = randomInt(7000, 9000)
    const cutoff = new Date(Date.UTC(year, 0, 14))
    const older = new Date(cutoff.getTime() - 1)
    const now = new Date(cutoff.getTime() + 180 * DAY_MS)
    const user = await createTestUser()
    const community = await insertTestCommunity({ createdById: user.id })
    const insertUsage = async (at: Date, costMicrounits: number, agentSlug = 'eval') => {
      const id = await insertTestAiUsageRecord({
        id: uuidv7({ msecs: at.getTime() }),
        communityId: community.id,
        costMicrounits,
        agentSlug,
      })
      ids.push(id)
      return id
    }
    const expired = await insertUsage(older, 11)
    await insertUsage(older, 100, 'eval-byo')
    const protectedUsage = await insertUsage(older, 17)
    const current = await insertUsage(cutoff, 21)
    const oldKey = await insertTestAiUsageResponseKey(uuidv7({ msecs: older.getTime() }), expired)
    const freshKey = await insertTestAiUsageResponseKey(
      uuidv7({ msecs: now.getTime() }),
      protectedUsage,
    )
    const month = `${year}-01-01`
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
    expect(await readRemainingHistoryIds(kind, ids)).toEqual([protectedUsage, current])
    expect(await readTestAiUsageResponseKey(oldKey)).toBeNull()
    expect(await readTestAiUsageResponseKey(freshKey)).toMatchObject({
      ai_usage_record_id: protectedUsage,
    })
    const folded = await readTestAiUsageRollups(community.id, month)
    expect(folded.communityCalls).toBe('1')
    expect(folded.communityCost).toBe('11')
    expect(BigInt(folded.globalCalls) - BigInt(before.globalCalls)).toBe(1n)
    expect(BigInt(folded.globalCost) - BigInt(before.globalCost)).toBe(11n)
    expect((await run(now)).histories[kind].changed).toBe(0)
    expect(await readTestAiUsageRollups(community.id, month)).toEqual(folded)

    expect((await run(new Date(now.getTime() + 90 * DAY_MS + 1))).histories[kind].changed).toBe(2)
    expect(await readTestAiUsageResponseKey(freshKey)).toBeNull()
    const complete = await readTestAiUsageRollups(community.id, month)
    expect(complete.communityCalls).toBe('3')
    expect(complete.communityCost).toBe('49')
    expect(BigInt(complete.globalCost) - BigInt(before.globalCost)).toBe(49n)
  })
})
