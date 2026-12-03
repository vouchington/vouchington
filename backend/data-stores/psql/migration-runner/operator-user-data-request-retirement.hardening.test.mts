import { describe, expect, it } from 'vitest'
import {
  createOperatorPartitionRaceSchema,
  withScopedPartitionOperator,
} from '@voucha/test-helpers/operator-partition-creation-race'
import {
  createExportRangeRaceTables,
  writePartitionRaceExportAttempt,
} from '@voucha/test-helpers/operator-partition-creation-fixtures'
import { parseClassifierPartitionRange } from './classifier-partition-range.mts'
import { guardAndCreateUserDataRequestRange } from './operator-user-data-request-partitions.mts'
import { retireUserDataRequestRange } from './operator-user-data-request-retirement.mts'

const input = { fromDate: '2020-02-01', toDate: '2020-02-02' }
const { fromId } = parseClassifierPartitionRange(input)
const emptyRange = { fromDate: '2020-01-01', toDate: '2020-01-02' }

describe('export retirement preflight', () => {
  it('refuses retained attempts and retires an empty range idempotently', async () => {
    const begin = await createOperatorPartitionRaceSchema()
    {
      await using setup = await begin()
      await createExportRangeRaceTables(setup, fromId)
      await writePartitionRaceExportAttempt(setup, fromId)
      await guardAndCreateUserDataRequestRange(setup, input)
      await guardAndCreateUserDataRequestRange(setup, emptyRange)
      await setup.commit()
    }
    await withScopedPartitionOperator(begin, async () => {
      await expect(retireUserDataRequestRange(input)).rejects.toThrow('S3 attempt keys')
      await retireUserDataRequestRange(emptyRange)
      await retireUserDataRequestRange(emptyRange)
    })
  })
})
