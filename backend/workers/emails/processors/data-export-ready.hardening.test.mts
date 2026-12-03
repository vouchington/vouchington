import { describe, expect, it, vi } from 'vitest'
import * as ses from '@modules/aws/ses'
import * as exportS3 from '@services/account-data-requests/s3'
import { createTestUser } from '@voucha/test-helpers'
import { createOperatorPartitionRaceSchema } from '@voucha/test-helpers/operator-partition-creation-race'
import { createExportRangeRaceTables } from '@voucha/test-helpers/operator-partition-creation-fixtures'
import {
  runExportRequestSplitOverlap,
  seedReadyPartitionRaceExport,
} from '@voucha/test-helpers/operator-export-lease-race'
import { parseClassifierPartitionRange } from '../../../data-stores/psql/migration-runner/classifier-partition-range.mts'
import { guardAndCreateUserDataRequestRange } from '../../../data-stores/psql/migration-runner/operator-user-data-request-partitions.mts'
import { processSendDataExportReadyEmail } from './data-export-ready.mts'

describe('export ready email during a partition split', () => {
  it('sends the notification when the request lookup waits for the split', async () => {
    const user = await createTestUser()
    const range = { fromDate: '2020-02-01', toDate: '2020-02-02' }
    const { fromId } = parseClassifierPartitionRange(range)
    const begin = await createOperatorPartitionRaceSchema(true)
    {
      await using setup = await begin()
      await createExportRangeRaceTables(setup, fromId, user.id)
      await seedReadyPartitionRaceExport(setup, fromId)
      await setup.commit()
    }
    const sendEmail = vi.spyOn(ses, 'sendEmail').mockResolvedValue({} as never)
    const signExport = vi
      .spyOn(exportS3, 'getExportDownloadUrl')
      .mockResolvedValue('https://downloads.example/export.zip')
    try {
      await runExportRequestSplitOverlap(
        begin,
        'createUserDataRequestRange:restoreAttempts',
        '/* getDataRequestById */',
        query => guardAndCreateUserDataRequestRange(query, range),
        () => processSendDataExportReadyEmail({ userId: user.id }, { requestId: fromId }),
      )
      expect(signExport).toHaveBeenCalledWith('partition-race.zip', expect.any(Number))
      expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: user.email_address }))
    } finally {
      signExport.mockRestore()
      sendEmail.mockRestore()
    }
  })
})
