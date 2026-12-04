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
  renameTestAiUsageMonth,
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
import type { PartitionDropOutcome } from '@data-stores/psql/migration-runner/monthly-partition-candidates'
import type { PartitionDropCandidate } from '@data-stores/psql/migration-runner/partition-drop-guard'
import { sentryCaptureExceptionMock } from '@voucha/test-helpers/vitest.setup.sentry-mock'
import { waitForRealGlideEvent } from '@voucha/test-helpers/real-glide-terminal-deadline'

const DAY_MS = 24 * 60 * 60 * 1000
const MAX_SCHEDULER_PASSES = 5

/**
 * Production refuses a partition that loses a lock to another session (lock_timeout, or NOWAIT on
 * a shared referenced table) and leaves it for the next scheduled monthly pass. The test database
 * is shared by every parallel test, and any AI usage writer takes a lock on the parent that the
 * drop needs, so only a partition refused for lock contention gets another pass, up to a bound.
 * Any other outcome is final and is asserted by the test.
 */
function isLockContention(outcome: PartitionDropOutcome): boolean {
  return outcome.outcome === 'refused' && outcome.reason === 'lock-contention'
}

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
        scheduledAiUsageRebuild: true,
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

  it('keeps raw usage and rollups when an attached month is misnamed', async () => {
    const year = 8700 + randomInt(600)
    const january = new Date(Date.UTC(year, 0, 1))
    const releaseMonth = await reserveTestAiUsageMonths([january])
    const ownedIds: string[] = []
    const ownedCommunityIds: string[] = []
    onTestFinished(() => releaseMonth(ownedIds, ownedCommunityIds))
    const user = await createTestUser()
    const community = await insertTestCommunity({ createdById: user.id })
    ownedCommunityIds.push(community.id)
    ownedIds.push(
      await insertTestAiUsageRecord({
        id: uuidv7({ msecs: january.getTime() + DAY_MS }),
        communityId: community.id,
        costMicrounits: 10,
      }),
    )
    const original = `ai_usage_records__p_${year}_01`
    const misnamed = `ai_usage_records__p_${year - 1}_12`
    const monthStart = `${year - 1}-12-01`
    const before = await readTestAiUsageRollups(community.id, monthStart)
    await renameTestAiUsageMonth(original, misnamed)
    try {
      await expect(
        retireMonthlyPartitionCandidate(
          { table: 'ai_usage_records', partition: misnamed, upperBound: january },
          new Date(january.getTime() + 180 * DAY_MS),
          1,
        ),
      ).resolves.toMatchObject({ outcome: 'refused', reason: 'retirement-error' })
      expect(await isTestAiUsagePartitionAttached(misnamed)).toBe(true)
      expect(await countTestAiUsageRows(ownedIds)).toBe(1)
      expect(await readTestAiUsageRollups(community.id, monthStart)).toEqual(before)
    } finally {
      await renameTestAiUsageMonth(misnamed, original)
    }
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
            const { client } = transaction
            const ended = Promise.withResolvers<void>()
            client.once('end', ended.resolve)
            try {
              await waitForRealGlideEvent(ended.promise, 'PostgreSQL retirement session end', 3_000)
            } finally {
              client.off('end', ended.resolve)
            }
            expired = true
          }
          return result
        },
      })
    }
    // A contended candidate rolled back with no effect, so it is retried before the next candidate
    // starts. The next candidate therefore still runs only after the first one's rollback.
    const retireWithPasses = async (candidate: PartitionDropCandidate) => {
      for (let pass = 1; ; pass += 1) {
        const outcome = await retireMonthlyPartitionCandidate(
          candidate,
          now,
          1,
          candidate === candidates[0] ? beginExpiring : beginTransaction,
        )
        if (!isLockContention(outcome) || pass >= MAX_SCHEDULER_PASSES) return outcome
      }
    }
    await expect(
      retireMonthlyDropCandidates(candidates, now, 1, retireWithPasses),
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
