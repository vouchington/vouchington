import { randomInt } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest'
import { v7 as uuidv7 } from 'uuid'
import { createTestUser, insertTestAiUsageRecord, insertTestCommunity } from '@voucha/test-helpers'
import { reserveSyntheticRunId } from '@voucha/test-helpers/data-stores/psql/classifier-runs/synthetic-run'
import {
  countTestAiUsageRows,
  hasTestClassifierIdentity,
  insertTestAiUsageResponseKey,
  readTestAiUsagePhysicalTableId,
  readTestAiUsageResponseKey,
  readTestAiUsageRollups,
  reserveTestAiUsageRetentionSweep,
} from '@voucha/test-helpers/entities/ai-usage-rollups'
import {
  isTestAiUsagePartitionAttached,
  reserveTestAiUsageMonths,
} from '@voucha/test-helpers/entities/ai-usage-monthly-partitions'
import { cleanupPartitions } from '@data-stores/psql/migration-runner/monthly-partitions'
import { getCommunityAiCostTotals } from '../ai-usage/totals.mts'

const DAY_MS = 24 * 60 * 60 * 1000

function targetMonth(monthStart: Date) {
  return { table: 'ai_usage_records', monthStart }
}

async function readCommunityCost(communityId: string) {
  let after: string | undefined
  for (;;) {
    // Each page is bounded, and the test community's rank can change in the shared database.
    const page = await getCommunityAiCostTotals({ limit: 100, after })
    const row = page.results.find(result => result.community_id === communityId)
    if (row) return row
    if (!page.page_info.has_next_page || !page.page_info.end_cursor) {
      throw new Error('Test community was absent from AI cost totals')
    }
    after = page.page_info.end_cursor
  }
}

describe('AI usage retention', () => {
  let releaseSweep: (() => Promise<void>) | undefined

  // no-mistakes-timeout-reason: other AI usage tests also take this advisory lock before shared partition DDL.
  beforeAll(async () => {
    releaseSweep = await reserveTestAiUsageRetentionSweep()
  }, 30_000)

  afterAll(async () => {
    await releaseSweep?.()
  })

  it('folds only complete months outside the configured retention window', async () => {
    const year = 7000 + randomInt(900)
    const january = new Date(Date.UTC(year, 0, 1))
    const february = new Date(Date.UTC(year, 1, 1))
    const releaseMonths = await reserveTestAiUsageMonths([january, february])
    const ownedIds: string[] = []
    const ownedCommunityIds: string[] = []
    onTestFinished(() => releaseMonths(ownedIds, ownedCommunityIds))

    const user = await createTestUser()
    const community = await insertTestCommunity({ createdById: user.id })
    ownedCommunityIds.push(community.id)
    const runId = await reserveSyntheticRunId()
    const janCommunity = await insertTestAiUsageRecord({
      id: uuidv7({ msecs: Date.UTC(year, 0, 31, 12) }),
      communityId: community.id,
      classifierRunId: runId,
      costMicrounits: 11,
    })
    ownedIds.push(janCommunity)
    const janGlobal = await insertTestAiUsageRecord({
      id: uuidv7({ msecs: Date.UTC(year, 0, 30, 12) }),
      costMicrounits: 13,
    })
    ownedIds.push(janGlobal)
    const febCommunity = await insertTestAiUsageRecord({
      id: uuidv7({ msecs: Date.UTC(year, 1, 1, 12) }),
      communityId: community.id,
      pricingStatus: 'unpriced',
    })
    ownedIds.push(febCommunity)
    const before = await readCommunityCost(community.id)
    expect(before).toMatchObject({
      request_count: 2,
      total_input_tokens: 200,
      total_output_tokens: 100,
      unpriced_request_count: 1,
      total_cost: { amount: '11', currency: 'usd' },
    })

    const eligibility = february.getTime() + 180 * DAY_MS
    const januaryOptions = { feedbackBatchSize: 1, target: targetMonth(january) }
    await expect(
      cleanupPartitions(new Date(eligibility - 1), januaryOptions),
    ).resolves.toMatchObject({
      outcomes: [{ outcome: 'refused', reason: 'inside-retention' }],
    })
    await expect(
      cleanupPartitions(new Date(eligibility), { ...januaryOptions, aiUsageRawRetentionDays: 181 }),
    ).resolves.toMatchObject({ outcomes: [{ outcome: 'refused', reason: 'inside-retention' }] })
    await expect(
      cleanupPartitions(new Date(eligibility + DAY_MS), {
        feedbackBatchSize: 1,
        target: targetMonth(february),
      }),
    ).resolves.toMatchObject({ outcomes: [{ outcome: 'refused', reason: 'inside-retention' }] })
    expect(await countTestAiUsageRows(ownedIds)).toBe(3)

    const retirement = () => cleanupPartitions(new Date(eligibility), januaryOptions)
    await expect(retirement()).resolves.toMatchObject({ outcomes: [{ outcome: 'dropped' }] })
    expect(await isTestAiUsagePartitionAttached(`ai_usage_records__p_${year}_01`)).toBe(false)
    expect(await countTestAiUsageRows([janCommunity, janGlobal])).toBe(0)
    expect(await countTestAiUsageRows([febCommunity])).toBe(1)
    expect(await hasTestClassifierIdentity(runId)).toBe(true)
    expect(await readCommunityCost(community.id)).toEqual(before)

    const monthStart = `${year}-01-01`
    const folded = await readTestAiUsageRollups(community.id, monthStart)
    expect(folded).toEqual({
      communityCalls: '1',
      communityCost: '11',
      globalCalls: '2',
      globalCost: '24',
      globalUnpricedCalls: '0',
      communityCurrency: 'usd',
      globalCurrency: 'usd',
    })
    await expect(retirement()).resolves.toMatchObject({ outcomes: [] })
    expect(await readTestAiUsageRollups(community.id, monthStart)).toEqual(folded)
  })

  it('rebuilds around exactly the protected response keys and folds each removed call once', async () => {
    const year = 8100 + randomInt(600)
    const month = new Date(Date.UTC(year, 2, 1))
    const releaseMonth = await reserveTestAiUsageMonths([month])
    const ownedIds: string[] = []
    const ownedCommunityIds: string[] = []
    onTestFinished(() => releaseMonth(ownedIds, ownedCommunityIds))

    const user = await createTestUser()
    const community = await insertTestCommunity({ createdById: user.id })
    ownedCommunityIds.push(community.id)
    const heldPriced = await insertTestAiUsageRecord({
      id: uuidv7({ msecs: Date.UTC(year, 2, 1, 12) }),
      communityId: community.id,
      costMicrounits: 41,
    })
    ownedIds.push(heldPriced)
    const heldUnpriced = await insertTestAiUsageRecord({
      id: uuidv7({ msecs: Date.UTC(year, 2, 2, 12) }),
      communityId: community.id,
      pricingStatus: 'unpriced',
    })
    ownedIds.push(heldUnpriced)
    const unheld = await insertTestAiUsageRecord({
      id: uuidv7({ msecs: Date.UTC(year, 2, 3, 12) }),
      communityId: community.id,
      costMicrounits: 43,
    })
    ownedIds.push(unheld)

    const eligibleAt = Date.UTC(year, 3, 1) + 180 * DAY_MS
    const keyCutoff = eligibleAt - 90 * DAY_MS
    const pricedKeyId = uuidv7({ msecs: keyCutoff })
    const unpricedKeyId = uuidv7({ msecs: keyCutoff })
    const pricedResponse = await insertTestAiUsageResponseKey(pricedKeyId, heldPriced)
    const unpricedResponse = await insertTestAiUsageResponseKey(unpricedKeyId, heldUnpriced)
    const expiredResponse = await insertTestAiUsageResponseKey(
      uuidv7({ msecs: keyCutoff - 1 }),
      unheld,
    )
    const pricedKey = { id: pricedKeyId, ai_usage_record_id: heldPriced }
    const unpricedKey = { id: unpricedKeyId, ai_usage_record_id: heldUnpriced }
    const monthStart = `${year}-03-01`
    const originalTableId = await readTestAiUsagePhysicalTableId(heldPriced)
    expect(originalTableId).not.toBeNull()
    const rollupBefore = await readTestAiUsageRollups(community.id, monthStart)
    const communityBefore = await readCommunityCost(community.id)
    expect(communityBefore).toMatchObject({
      request_count: 3,
      unpriced_request_count: 1,
      total_cost: { amount: '84', currency: 'usd' },
    })
    const retire = (referenceDate: Date, maxHeldRows: number, scheduledAiUsageRebuild?: boolean) =>
      cleanupPartitions(referenceDate, {
        feedbackBatchSize: 1,
        maxHeldRows,
        scheduledAiUsageRebuild,
        target: targetMonth(month),
      })

    await expect(retire(new Date(eligibleAt), 2)).resolves.toMatchObject({
      outcomes: [{ outcome: 'refused', reason: 'in-flight' }],
    })
    await expect(retire(new Date(eligibleAt), 1, true)).resolves.toMatchObject({
      outcomes: [{ outcome: 'refused', reason: 'held-rows-over-cap', maxHeldRows: 1 }],
    })
    expect(await countTestAiUsageRows(ownedIds)).toBe(3)
    expect(await readTestAiUsageResponseKey(expiredResponse)).not.toBeNull()
    expect(await readTestAiUsageRollups(community.id, monthStart)).toEqual(rollupBefore)

    await expect(retire(new Date(eligibleAt), 2, true)).resolves.toMatchObject({
      outcomes: [{ outcome: 'compacted' }],
    })
    expect(await isTestAiUsagePartitionAttached(`ai_usage_records__p_${year}_03`)).toBe(true)
    const rebuiltTableId = await readTestAiUsagePhysicalTableId(heldPriced)
    expect(rebuiltTableId).not.toBeNull()
    expect(rebuiltTableId).not.toBe(originalTableId)
    expect(await countTestAiUsageRows([heldPriced, heldUnpriced])).toBe(2)
    expect(await countTestAiUsageRows([unheld])).toBe(0)
    expect(await readTestAiUsageResponseKey(pricedResponse)).toEqual(pricedKey)
    expect(await readTestAiUsageResponseKey(unpricedResponse)).toEqual(unpricedKey)
    expect(await readTestAiUsageResponseKey(expiredResponse)).toBeNull()
    const compacted = await readTestAiUsageRollups(community.id, monthStart)
    expect(compacted).toMatchObject({
      communityCalls: '1',
      communityCost: '43',
      globalCalls: '1',
      globalCost: '43',
      globalUnpricedCalls: '0',
    })
    expect(await readCommunityCost(community.id)).toEqual(communityBefore)

    await expect(retire(new Date(eligibleAt), 2, true)).resolves.toMatchObject({
      outcomes: [{ outcome: 'refused', reason: 'in-flight' }],
    })
    expect(await readTestAiUsagePhysicalTableId(heldPriced)).toBe(rebuiltTableId)
    expect(await readTestAiUsageRollups(community.id, monthStart)).toEqual(compacted)

    await expect(retire(new Date(eligibleAt + 1), 2, true)).resolves.toMatchObject({
      outcomes: [{ outcome: 'dropped' }],
    })
    expect(await isTestAiUsagePartitionAttached(`ai_usage_records__p_${year}_03`)).toBe(false)
    expect(await countTestAiUsageRows(ownedIds)).toBe(0)
    expect(await readTestAiUsageResponseKey(pricedResponse)).toBeNull()
    expect(await readTestAiUsageResponseKey(unpricedResponse)).toBeNull()
    expect(await readTestAiUsageRollups(community.id, monthStart)).toMatchObject({
      communityCalls: '3',
      communityCost: '84',
      globalCalls: '3',
      globalCost: '84',
      globalUnpricedCalls: '1',
    })
    expect(await readCommunityCost(community.id)).toEqual(communityBefore)
  })
})
