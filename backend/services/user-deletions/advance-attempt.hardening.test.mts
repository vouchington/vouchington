import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import {
  getUserDeletionCompletionAuditForTest,
  getUserDeletionRequestForTest,
} from '@voucha/test-helpers/services/user-deletions/user-deletion-lifecycle'
import { createOperatorPartitionRaceSchema } from '@voucha/test-helpers/operator-partition-creation-race'
import { createExportRangeRaceTables } from '@voucha/test-helpers/operator-partition-creation-fixtures'
import {
  failPartitionRaceExport,
  runExportPartitionOverlap,
  withExportPartitionRaceTransactions,
} from '@voucha/test-helpers/operator-export-lease-race'
import { createUserDeletionRequest } from './create.mts'
import { processUserDeletionBatch } from './lifecycle.mts'
import { completeUserDeletionExternalWorks } from './external-work.mts'
import { processUserDeletionAccountDataBatch } from '../users/delete-phase-account-data.mts'
import { parseClassifierPartitionRange } from '../../data-stores/psql/migration-runner/classifier-partition-range.mts'
import { guardAndCreateUserDataRequestRange } from '../../data-stores/psql/migration-runner/operator-user-data-request-partitions.mts'
import { guardAndRetireUserDataRequestRange } from '../../data-stores/psql/migration-runner/operator-user-data-request-retirement.mts'

const range = { fromDate: '2020-02-01', toDate: '2020-02-02' }
const { fromId } = parseClassifierPartitionRange(range)

describe('account erasure during an export split', () => {
  it.each([
    { marker: null, scenario: 'a split leaves an attempt past finalization' },
    { marker: 'restoreAttempts', scenario: 'account-data scans after both attaches' },
    { marker: 'attachAttempts', scenario: 'account-data scans a staged attempt' },
  ])('finishes erasure when $scenario', async ({ marker }) => {
    const user = await createTestUser({ withEmail: false })
    const deletion = await createUserDeletionRequest(user.id, user.id)
    const begin = await createOperatorPartitionRaceSchema(true)
    {
      await using setup = await begin()
      await createExportRangeRaceTables(setup, fromId, user.id)
      await failPartitionRaceExport(setup, fromId)
      await setup.commit()
    }
    if (!marker) {
      // Model an account-data page that missed the row. The attempt is moved by real split DDL.
      await using operator = await begin()
      await guardAndCreateUserDataRequestRange(operator, range)
      await operator.commit()
    } else {
      await runExportPartitionOverlap(
        begin,
        `createUserDataRequestRange:${marker}`,
        '/* processUserDeletionAccountData:exportAttempts */',
        query => guardAndCreateUserDataRequestRange(query, range),
        () => processUserDeletionAccountDataBatch(user.id, deletion.id, 10),
      )
    }

    let attempt = deletion.processingAttemptId
    const expectedKey = `${fromId}/${fromId}.zip`
    const recordedKeys = new Set<string | null>()
    async function finishExternalWork() {
      const audit = await getUserDeletionCompletionAuditForTest(deletion.id)
      for (const { workKey } of audit.externalWorks) recordedKeys.add(workKey)
      await completeUserDeletionExternalWorks(deletion.id, 's3-export', [expectedKey])
    }
    // Start at finalization with the state left by the split and the first scan.
    for (let phase = 0; phase < 7; phase += 1) {
      const successor = await processUserDeletionBatch(deletion.id, attempt, {
        async processPhaseBatch({ phase: currentPhase }) {
          if (currentPhase === 'external-work') {
            await finishExternalWork()
          }
          return { hasMore: false }
        },
      })
      if (!successor) throw new Error('Erasure stopped before finalization')
      attempt = successor.processingAttemptId
    }
    await withExportPartitionRaceTransactions(begin, async () => {
      const restart = await processUserDeletionBatch(deletion.id, attempt, {
        async processPhaseBatch() {
          return { hasMore: false }
        },
      })
      const nextPhase = (await getUserDeletionRequestForTest(deletion.id))?.currentPhase
      expect(marker ? ['account-data', 'finalize'] : ['account-data']).toContain(nextPhase)
      let pending = restart
      for (let page = 0; pending && page < 10; page += 1) {
        pending = await processUserDeletionBatch(deletion.id, pending.processingAttemptId, {
          async processPhaseBatch({ phase, batchSize }) {
            if (phase === 'account-data') {
              return processUserDeletionAccountDataBatch(user.id, deletion.id, batchSize)
            }
            if (phase === 'external-work') {
              await finishExternalWork()
            }
            return { hasMore: false }
          },
        })
      }
      expect(await getUserDeletionRequestForTest(deletion.id)).toMatchObject({
        completedAt: expect.any(Date),
      })
      expect(recordedKeys).toContain(expectedKey)
    })
  })

  it('returns to account-data when finalization overlaps retirement of a different range', async () => {
    const user = await createTestUser({ withEmail: false })
    const deletion = await createUserDeletionRequest(user.id, user.id)
    const begin = await createOperatorPartitionRaceSchema(true)
    const retiredRange = { fromDate: '2020-01-01', toDate: '2020-01-02' }
    {
      await using setup = await begin()
      await createExportRangeRaceTables(setup, fromId, user.id)
      await failPartitionRaceExport(setup, fromId)
      await guardAndCreateUserDataRequestRange(setup, retiredRange)
      await setup.commit()
    }
    const deps = {
      async processPhaseBatch() {
        return { hasMore: false }
      },
    }
    let attempt = deletion.processingAttemptId
    for (let phase = 0; phase < 7; phase += 1) {
      const successor = await processUserDeletionBatch(deletion.id, attempt, deps)
      if (!successor) throw new Error('Erasure stopped before finalization')
      attempt = successor.processingAttemptId
    }
    const successor = await runExportPartitionOverlap(
      begin,
      'retireUserDataRequestRange:dropAttempts',
      '/* advanceUserDeletionAttempt:canComplete */',
      query =>
        guardAndRetireUserDataRequestRange(query, retiredRange, new Date('2026-10-23T00:00:00Z')),
      () => processUserDeletionBatch(deletion.id, attempt, deps),
    )
    expect(await getUserDeletionRequestForTest(deletion.id)).toMatchObject({
      currentPhase: 'account-data',
      processingAttemptId: successor?.processingAttemptId,
    })
  })
})
