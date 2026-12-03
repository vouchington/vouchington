import { describe, expect, it } from 'vitest'
import { createOperatorPartitionRaceSchema } from '@voucha/test-helpers/operator-partition-creation-race'
import {
  runExportPartitionOverlap,
  withExportPartitionRaceTransactions,
} from '@voucha/test-helpers/operator-export-lease-race'
import {
  createExportRangeRaceTables,
  readPartitionRaceExportLease,
  startPartitionRaceExport,
} from '@voucha/test-helpers/operator-partition-creation-fixtures'
import { parseClassifierPartitionRange } from '../../data-stores/psql/migration-runner/classifier-partition-range.mts'
import { guardAndCreateUserDataRequestRange } from '../../data-stores/psql/migration-runner/operator-user-data-request-partitions.mts'
import { finishDataRequestUpload, leaseDataRequestUpload } from './update.mts'

describe('clearing the upload lease during a split', () => {
  it('clears the moved attempt after the upload finishes', async () => {
    const begin = await createOperatorPartitionRaceSchema()
    const input = { fromDate: '2020-02-01', toDate: '2020-02-02' }
    const { fromId } = parseClassifierPartitionRange(input)
    {
      await using setup = await begin()
      await createExportRangeRaceTables(setup, fromId)
      await startPartitionRaceExport(setup, fromId)
      await setup.commit()
    }
    expect(
      await withExportPartitionRaceTransactions(begin, () =>
        leaseDataRequestUpload(fromId, fromId),
      ),
    ).toBeInstanceOf(Date)
    await runExportPartitionOverlap(
      begin,
      'createUserDataRequestRange:attachAttempts',
      '/* finishDataRequestUpload */',
      query => guardAndCreateUserDataRequestRange(query, input),
      () => finishDataRequestUpload(fromId, fromId),
    )
    await using check = await begin()
    expect(await readPartitionRaceExportLease(check, fromId)).toBeNull()
  })
})
