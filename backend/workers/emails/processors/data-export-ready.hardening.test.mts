import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import { S3Buckets } from '@modules/aws'
import * as ses from '@modules/aws/ses'
import { verifyEmulatorSesIdentities } from '@voucha/test-helpers/aws-emulator-ses'
import {
  deleteS3Object,
  putS3Object,
  sendToPresignedS3Url,
} from '@voucha/test-helpers/aws-emulator-s3'
import { createTestUser } from '@voucha/test-helpers'
import { addVerifiedEmailForUser } from '@voucha/test-helpers/entities/email-addresses'
import { createOperatorPartitionRaceSchema } from '@voucha/test-helpers/operator-partition-creation-race'
import { createExportRangeRaceTables } from '@voucha/test-helpers/operator-partition-creation-fixtures'
import {
  runExportPartitionOverlap,
  seedReadyPartitionRaceExport,
} from '@voucha/test-helpers/operator-export-lease-race'
import { parseClassifierPartitionRange } from '../../../data-stores/psql/migration-runner/classifier-partition-range.mts'
import { guardAndCreateUserDataRequestRange } from '../../../data-stores/psql/migration-runner/operator-user-data-request-partitions.mts'
import { processSendDataExportReadyEmail } from './data-export-ready.mts'

describe('export ready email during a partition split', () => {
  const key = randomUUID()
  const domain = `partition-export-${key}.example.test`
  const recipient = `tests+export-${key}@voucha.ai`
  beforeAll(() => verifyEmulatorSesIdentities(domain, recipient))

  it('sends the notification when the request lookup waits for the split', async () => {
    const user = await createTestUser({ withEmail: false })
    await addVerifiedEmailForUser(user.id, recipient, true)
    const range = { fromDate: '2020-02-01', toDate: '2020-02-02' }
    const { fromId } = parseClassifierPartitionRange(range)
    const bucket = S3Buckets.userExports
    const objectKey = `${user.id}/export.zip`
    const content = 'partition race export fixture'
    await putS3Object({ Bucket: bucket, Key: objectKey, Body: content })
    onTestFinished(() => deleteS3Object(bucket, objectKey))
    const begin = await createOperatorPartitionRaceSchema(true)
    {
      await using setup = await begin()
      await createExportRangeRaceTables(setup, fromId, user.id)
      await seedReadyPartitionRaceExport(setup, fromId, objectKey)
      await setup.commit()
    }
    vi.stubEnv('SES_SOURCE_EMAIL', `sender@${domain}`)
    vi.stubEnv('SES_BCC_EMAIL', `bcc@${domain}`)
    const sendEmail = vi.spyOn(ses, 'sendEmail')
    try {
      await runExportPartitionOverlap(
        begin,
        'createUserDataRequestRange:restoreAttempts',
        '/* getDataRequestById */',
        query => guardAndCreateUserDataRequestRange(query, range),
        () => processSendDataExportReadyEmail({ userId: user.id }, { requestId: fromId }),
      )
      expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: recipient }))
      await expect(sendEmail.mock.results[0]?.value).resolves.toMatchObject({
        $metadata: { httpStatusCode: 200 },
        MessageId: expect.any(String),
      })
      const url = sendEmail.mock.calls[0]?.[0].text?.match(
        /https?:\/\/\S+X-Amz-Signature=\S+/u,
      )?.[0]
      if (!url) throw new Error('The ready email did not contain a signed download URL')
      await expect(sendToPresignedS3Url(url, { method: 'GET' })).resolves.toEqual({
        status: 200,
        body: content,
      })
    } finally {
      sendEmail.mockRestore()
      vi.unstubAllEnvs()
    }
  })
})
