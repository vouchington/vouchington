import { randomInt } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest'
import { v7 as uuidv7 } from 'uuid'
import {
  beginTransaction,
  createTestUser,
  insertTestAiUsageRecord,
  insertTestCommunity,
} from '@voucha/test-helpers'
import {
  isTestAiUsagePartitionAttached,
  reserveTestAiUsageMonths,
} from '@voucha/test-helpers/entities/ai-usage-monthly-partitions'
import {
  countTestAiUsageRows,
  insertTestAiUsageResponseKey,
  readTestAiUsagePhysicalTableId,
  readTestAiUsageResponseKey,
  readTestAiUsageRollups,
  reserveTestAiUsageRetentionSweep,
  seedTestAiUsageCommunityRollup,
} from '@voucha/test-helpers/entities/ai-usage-rollups'
import {
  cleanupPartitions,
  retireMonthlyDropCandidates,
  retireMonthlyPartitionCandidate,
} from '@data-stores/psql/migration-runner/monthly-partitions'
import { sentryCaptureExceptionMock } from '@voucha/test-helpers/vitest.setup.sentry-mock'
import { setTestAiUsageRetirementExpiry } from '@voucha/test-helpers/entities/ai-usage-partition-retirement'

const DAY_MS = 24 * 60 * 60 * 1000

describe('AI usage monthly fold overflow', () => {
  let releaseSweep: (() => Promise<void>) | undefined

  // no-mistakes-timeout-reason: other AI usage tests also take this advisory lock before shared partition DDL.
  beforeAll(async () => {
    releaseSweep = await reserveTestAiUsageRetentionSweep()
  }, 30_000)

  afterAll(async () => {
    await releaseSweep?.()
  })

  it('keeps the original partition, rows, keys and rollups when a monthly sum overflows', async () => {
    const year = 8700 + randomInt(600)
    const monthStart = `${year}-01-01`
    const january = new Date(Date.UTC(year, 0, 1))
    const releaseMonth = await reserveTestAiUsageMonths([january])
    const ownedIds: string[] = []
    const ownedCommunityIds: string[] = []
    onTestFinished(() => releaseMonth(ownedIds, ownedCommunityIds))

    const user = await createTestUser()
    const community = await insertTestCommunity({ createdById: user.id })
    ownedCommunityIds.push(community.id)
    const rawId = await insertTestAiUsageRecord({
      id: uuidv7({ msecs: Date.UTC(year, 0, 2, 12) }),
      communityId: community.id,
      costMicrounits: 10,
    })
    ownedIds.push(rawId)
    const heldId = await insertTestAiUsageRecord({
      id: uuidv7({ msecs: Date.UTC(year, 0, 3, 12) }),
      communityId: community.id,
      costMicrounits: 14,
    })
    ownedIds.push(heldId)
    const eligibleAt = Date.UTC(year, 1, 1) + 180 * DAY_MS
    const keyId = uuidv7({ msecs: eligibleAt - 30 * DAY_MS })
    const responseId = await insertTestAiUsageResponseKey(keyId, heldId)
    const nearMax = (9_223_372_036_854_775_807n - 7n).toString()
    await seedTestAiUsageCommunityRollup(community.id, monthStart, nearMax)
    const before = await readTestAiUsageRollups(community.id, monthStart)
    const tableBefore = await readTestAiUsagePhysicalTableId(rawId)
    expect(tableBefore).not.toBeNull()

    const captureOffset = sentryCaptureExceptionMock.mock.calls.length
    await expect(
      cleanupPartitions(new Date(eligibleAt), {
        feedbackBatchSize: 1,
        maxHeldRows: 1,
        target: { table: 'ai_usage_records', monthStart: january },
      }),
    ).resolves.toMatchObject({ outcomes: [{ outcome: 'refused', reason: 'retirement-error' }] })
    expect(
      sentryCaptureExceptionMock.mock.calls.slice(captureOffset).map(([reported]) => reported),
    ).toContainEqual(expect.objectContaining({ cause: expect.objectContaining({ code: '22003' }) }))
    expect(await isTestAiUsagePartitionAttached(`ai_usage_records__p_${year}_01`)).toBe(true)
    expect(await readTestAiUsagePhysicalTableId(rawId)).toBe(tableBefore)
    expect(await countTestAiUsageRows(ownedIds)).toBe(2)
    expect(await readTestAiUsageResponseKey(responseId)).toEqual({
      id: keyId,
      ai_usage_record_id: heldId,
    })
    expect(await readTestAiUsageRollups(community.id, monthStart)).toEqual(before)
  })

  it('rolls back an expired retirement session and proceeds to the next candidate', async () => {
    const year = 8700 + randomInt(600)
    const january = new Date(Date.UTC(year, 0, 1))
    const february = new Date(Date.UTC(year, 1, 1))
    const releaseMonths = await reserveTestAiUsageMonths([january, february])
    const ownedIds: string[] = []
    onTestFinished(() => releaseMonths(ownedIds, []))
    const rawId = await insertTestAiUsageRecord({
      id: uuidv7({ msecs: january.getTime() + DAY_MS }),
      costMicrounits: 10,
    })
    ownedIds.push(rawId)
    const candidates = ['01', '02'].map((month, index) => ({
      table: 'ai_usage_records',
      partition: `ai_usage_records__p_${year}_${month}`,
      upperBound: new Date(Date.UTC(year, index + 1, 1)),
    }))
    const now = new Date(Date.UTC(year, 2, 1) + 180 * DAY_MS)
    let expired = false
    const beginExpiring = async () => {
      const transaction = await beginTransaction()
      return new Proxy(transaction, {
        async apply(query, receiver, args) {
          const result = await Reflect.apply(query, receiver, args)
          if (String(args[0]).includes('retireAiUsagePartition:fold')) {
            const ended = new Promise<void>(resolve => {
              transaction.client.once('end', resolve)
            })
            await setTestAiUsageRetirementExpiry(transaction)
            await ended
            expired = true
          }
          return result
        },
      })
    }
    await expect(
      retireMonthlyDropCandidates(candidates, now, 1, candidate =>
        retireMonthlyPartitionCandidate(
          candidate,
          now,
          1,
          candidate === candidates[0] ? beginExpiring : beginTransaction,
        ),
      ),
    ).resolves.toEqual([
      expect.objectContaining({ outcome: 'refused', reason: 'retirement-error' }),
      expect.objectContaining({ outcome: 'dropped' }),
    ])
    expect(expired).toBe(true)
    expect(await isTestAiUsagePartitionAttached(candidates[0]!.partition)).toBe(true)
    expect(await isTestAiUsagePartitionAttached(candidates[1]!.partition)).toBe(false)
    expect(await countTestAiUsageRows(ownedIds)).toBe(1)
  })
})
