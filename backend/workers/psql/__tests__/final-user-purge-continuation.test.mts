import { createHash, randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { describe, expect, it, onTestFinished } from 'vitest'
import {
  createTestRetentionWindow,
  createTestUserDirect,
  getTestUserRaw,
  insertTestCommunity,
  insertTestCommunityMember,
  softDeleteUserAt,
  suspendTestUser,
} from '@voucha/test-helpers'
import { getTestPurgeCommunity } from '@voucha/test-helpers/user-purge-communities'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { rejectQuery } from '@voucha/test-helpers/injected-failures'
import { interceptPostgresTransactionsForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { dataRetentionConfig } from '@services/data-retention/config'
import { psql } from '@queues/psql/queues'
import type { PsqlRetentionJobData } from '@queues/psql/types'
import processPsql from '../processors.mts'

// Three steps settle this purge. The rest leave room for steps a concurrent transaction defers.
const MAX_STEPS = 10

/** Abort the page that archives this owner's community, as a serialization conflict would. */
function deferArchivePage(ownerId: string): () => void {
  return interceptPostgresTransactionsForTest(query =>
    rejectQuery(
      query,
      (statement, values) =>
        statement.includes('cleanupUserOwnedCommunities:removeArchivedOwners') &&
        values.includes(ownerId),
      Object.assign(new Error('serialization failure'), { code: '40001' }),
    ),
  )
}

describe('final user purge continuation', () => {
  it.each([
    { name: 'without a forced deferral', forceDeferral: false },
    { name: 'when the resumed page is deferred', forceDeferral: true },
  ])('carries the moderator cursor until the purge settles $name', async ({ forceDeferral }) => {
    const owner = await createTestUserDirect()
    const moderator = await createTestUserDirect()
    const outside = await createTestUserDirect()
    const community = await insertTestCommunity({ createdById: owner.id })
    await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
    const membership = await insertTestCommunityMember({
      communityId: community.id,
      userId: moderator.id,
      role: 'moderator',
    })
    await suspendTestUser(moderator.id)
    const window = createTestRetentionWindow()
    await softDeleteUserAt(owner.id, window.firstEligibleDate)
    await softDeleteUserAt(outside.id, window.firstEligibleDate)
    const outsideBefore = await getTestUserRaw(outside.id)
    const restore = overrideDynamicConfigFieldsForTest(dataRetentionConfig, {
      community_moderator_scan_page_size: 1,
    })
    onTestFinished(restore)

    const initialJobId = `retention-test-${randomUUID()}`
    const runId = createHash('sha256').update(initialJobId).digest('hex')
    const idAt = (step: number) => `data-retention-cleanup__${runId}__${step}`
    onTestFinished(async () => {
      const steps = Array.from({ length: MAX_STEPS }, (_, index) => index + 1)
      await Promise.all(steps.map(async step => (await psql.getJob(idAt(step)))?.remove()))
    })
    const options = {
      retention: {
        families: ['softDeletedUsers'] as const,
        softDeletedUsers: {
          userIds: [owner.id],
          batchSize: 10,
          maxBatches: 1,
          now: window.now,
          retentionDays: window.retentionDays,
          lowerBoundDate: window.lowerBoundDate,
        },
      },
    }
    const userPurge = {
      userId: owner.id,
      communityId: community.id,
      afterModeratorId: membership.id,
    }
    // A deferred step leaves the purge at the stage it was already at, so it adds no stage here.
    const discovering = { userPurge: undefined, sensitive: false, archived: false }
    const resuming = { userPurge, sensitive: true, archived: false }
    const deleting = { userPurge: undefined, sensitive: false, archived: true }
    const stages: { userPurge: unknown; sensitive: boolean; archived: boolean }[] = [discovering]
    let job: { id: string; data: Partial<PsqlRetentionJobData> } = { id: initialJobId, data: {} }
    let deferredStage: (typeof stages)[number] | undefined
    let settled: unknown
    for (let step = 1; step <= MAX_STEPS; step++) {
      const deferring =
        forceDeferral && !deferredStage && job.data.continuation?.userPurge !== undefined
      const restoreTransactions = deferring ? deferArchivePage(owner.id) : undefined
      const result = await processPsql(
        'dataRetentionCleanup',
        job.data,
        undefined,
        job.id,
        options,
      ).finally(restoreTransactions)
      const next = await psql.getJob(idAt(step))
      if (!next) {
        settled = result
        break
      }
      expect(result).toMatchObject({ softDeletedUsers: { deleted: 0, hasMore: true } })
      expect(next.data).toMatchObject({ continuation: { runId, step } })
      expect(await getTestUserRaw(owner.id)).not.toBeNull()
      const data = next.data as PsqlRetentionJobData
      const stage = {
        userPurge: data.continuation?.userPurge,
        sensitive: 'sensitive' in next.opts && next.opts.sensitive === true,
        archived: (await getTestPurgeCommunity(community.id))?.archived_at instanceof Date,
      }
      if (deferring) deferredStage = stage
      if (!isDeepStrictEqual(stage, stages.at(-1))) stages.push(stage)
      job = { id: next.id, data }
    }
    expect(deferredStage).toEqual(forceDeferral ? resuming : undefined)
    expect(stages).toEqual([discovering, resuming, deleting])
    expect(settled).toMatchObject({ softDeletedUsers: { deleted: 1, hasMore: false } })
    expect(await getTestUserRaw(owner.id)).toBeNull()
    expect(await getTestUserRaw(outside.id)).toEqual(outsideBefore)
    expect(await getTestPurgeCommunity(community.id)).toMatchObject({
      archived_at: expect.any(Date),
    })
  })
})
