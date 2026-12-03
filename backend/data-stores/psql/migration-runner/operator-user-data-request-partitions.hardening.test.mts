import { describe, expect, it } from 'vitest'
import {
  beforePartitionStatement,
  createOperatorPartitionRaceSchema,
  readAttachedDefaults,
} from '@voucha/test-helpers/operator-partition-creation-race'
import {
  createExportRangeRaceTables,
  createPartitionRaceExportUser,
  invalidatePartitionRaceExportReference,
  readPartitionRaceExportRange,
  readPartitionRaceExportLease,
  startPartitionRaceExport,
  writePartitionRaceExportAttempt,
} from '@voucha/test-helpers/operator-partition-creation-fixtures'
import { parseClassifierPartitionRange } from './classifier-partition-range.mts'
import { guardAndCreateUserDataRequestRange } from './operator-user-data-request-partitions.mts'
import { guardAndRetireUserDataRequestRange } from './operator-user-data-request-retirement.mts'
import {
  runExportLeaseAfterTwoDeadlocks,
  runExportPartitionLeaseOverlap,
  runExportRequestSplitOverlap,
  seedReadyPartitionRaceExport,
} from '@voucha/test-helpers/operator-export-lease-race'
import { markDataRequestProcessing } from '../../../services/account-data-requests/update.mts'
import { markDataRequestReady } from '../../../services/account-data-requests/complete.mts'
import { getLatestDataRequest } from '../../../services/account-data-requests/get.mts'

const input = { fromDate: '2020-02-01', toDate: '2020-02-02' }
const { fromId, nameSuffix } = parseClassifierPartitionRange(input)
const exportTables = ['user_data_request_attempts', 'user_data_requests']

describe('partition creation with concurrent writes', () => {
  it.each([
    { stage: 'createAttempts', status: 'created' },
    { stage: 'attachAttempts', status: '23514' },
  ])('preserves a concurrent export attempt at $stage', async ({ stage, status }) => {
    const begin = await createOperatorPartitionRaceSchema()
    {
      await using setup = await begin()
      await createExportRangeRaceTables(setup, fromId)
      await setup.commit()
    }

    {
      await using operator = await begin()
      const create = guardAndCreateUserDataRequestRange(
        beforePartitionStatement(operator, `createUserDataRequestRange:${stage}`, async () => {
          await using producer = await begin()
          await writePartitionRaceExportAttempt(producer, fromId)
          await producer.commit()
        }),
        input,
      )
      const result = await create
        .then(async () => {
          await operator.commit()
          return 'created'
        })
        .catch((err: unknown) => {
          if (err instanceof Error && 'code' in err && err.code === '23514') return err.code
          throw err
        })
      expect(result).toBe(status)
    }
    if (status === '23514') {
      await using retry = await begin()
      await guardAndCreateUserDataRequestRange(retry, input)
      await retry.commit()
    }

    await using check = await begin()
    expect(await readAttachedDefaults(check, exportTables)).toEqual(exportTables)
    const rows = await readPartitionRaceExportRange(check, fromId)
    expect(rows).toEqual([
      {
        processing_attempts: 1,
        processing_attempt_id: fromId,
        request_id: fromId,
        partition: `user_data_request_attempts__${nameSuffix}`,
      },
    ])
    await expect(invalidatePartitionRaceExportReference(check, fromId)).rejects.toMatchObject({
      code: '23503',
    })
  })

  it.each(['split', 'retire'] as const)(
    'retries a deadlocked upload lease during range %s',
    async operation => {
      const begin = await createOperatorPartitionRaceSchema()
      const retiredRange = { fromDate: '2020-01-01', toDate: '2020-01-02' }
      {
        await using setup = await begin()
        await createExportRangeRaceTables(setup, fromId)
        await startPartitionRaceExport(setup, fromId)
        if (operation === 'retire') await guardAndCreateUserDataRequestRange(setup, retiredRange)
        await setup.commit()
      }

      const result = await runExportPartitionLeaseOverlap(begin, fromId, operation, query =>
        operation === 'split'
          ? guardAndCreateUserDataRequestRange(query, input)
          : guardAndRetireUserDataRequestRange(
              query,
              retiredRange,
              new Date('2026-10-23T00:00:00Z'),
            ),
      )
      expect(result.attempts).toBeGreaterThanOrEqual(2)
      expect(result.lease).toBeInstanceOf(Date)
      await using check = await begin()
      expect(await readPartitionRaceExportLease(check, fromId)).toEqual(result.lease)
    },
  )

  it('commits the third lease transaction after two deadlock aborts', async () => {
    const begin = await createOperatorPartitionRaceSchema()
    {
      await using setup = await begin()
      await createExportRangeRaceTables(setup, fromId)
      await startPartitionRaceExport(setup, fromId)
      await setup.commit()
    }
    const result = await runExportLeaseAfterTwoDeadlocks(begin, fromId)
    expect(result).toEqual({ attempts: 3, lease: expect.any(Date) })
    await using check = await begin()
    expect(await readPartitionRaceExportLease(check, fromId)).toEqual(result.lease)
  })

  it('claims a queued export whose owner lookup waits for the split', async () => {
    const begin = await createOperatorPartitionRaceSchema()
    {
      await using setup = await begin()
      await createExportRangeRaceTables(setup, fromId)
      await createPartitionRaceExportUser(setup, fromId)
      await setup.commit()
    }
    await expect(
      runExportRequestSplitOverlap(
        begin,
        'createUserDataRequestRange:restoreAttempts',
        '/* markDataRequestProcessing:user */',
        query => guardAndCreateUserDataRequestRange(query, input),
        () => markDataRequestProcessing(fromId),
      ),
    ).resolves.toBe(true)
  })

  it('saves the uploaded export when completion waits for the request attach', async () => {
    const begin = await createOperatorPartitionRaceSchema()
    {
      await using setup = await begin()
      await createExportRangeRaceTables(setup, fromId)
      await startPartitionRaceExport(setup, fromId)
      await setup.commit()
    }
    await expect(
      runExportRequestSplitOverlap(
        begin,
        'createUserDataRequestRange:attachRequests',
        '/* markDataRequestReady */',
        query => guardAndCreateUserDataRequestRange(query, input),
        () =>
          markDataRequestReady(
            fromId,
            'partition-race.zip',
            new Date(Date.now() + 86_400_000),
            fromId,
          ),
      ),
    ).resolves.toBe(true)
  })

  it('finds the latest export when its lookup waits for the split', async () => {
    const begin = await createOperatorPartitionRaceSchema()
    {
      await using setup = await begin()
      await createExportRangeRaceTables(setup, fromId)
      await seedReadyPartitionRaceExport(setup, fromId)
      await setup.commit()
    }
    await expect(
      runExportRequestSplitOverlap(
        begin,
        'createUserDataRequestRange:restoreAttempts',
        '/* getLatestDataRequest */',
        query => guardAndCreateUserDataRequestRange(query, input),
        () => getLatestDataRequest(fromId, fromId),
      ),
    ).resolves.toMatchObject({ id: fromId, status: 'ready' })
  })
})
