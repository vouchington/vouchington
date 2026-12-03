import { describe, expect, it } from 'vitest'
import {
  beforePartitionStatement,
  createOperatorPartitionRaceSchema,
  readAttachedDefaults,
} from '@voucha/test-helpers/operator-partition-creation-race'
import {
  createExportRangeRaceTables,
  invalidatePartitionRaceExportReference,
  readPartitionRaceExportRange,
  readPartitionRaceExportLease,
  startPartitionRaceExport,
  writePartitionRaceExportAttempt,
} from '@voucha/test-helpers/operator-partition-creation-fixtures'
import { parseClassifierPartitionRange } from './classifier-partition-range.mts'
import { guardAndCreateUserDataRequestRange } from './operator-user-data-request-partitions.mts'
import { guardAndRetireUserDataRequestRange } from './operator-user-data-request-retirement.mts'
import { runExportPartitionLeaseOverlap } from '@voucha/test-helpers/operator-export-lease-race'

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
})
