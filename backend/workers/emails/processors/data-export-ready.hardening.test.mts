import { createRequire } from 'node:module'
import { beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import { S3Buckets } from '@modules/aws'
import * as ses from '@modules/aws/ses'
import {
  deleteS3Object,
  putS3Object,
  sendToPresignedS3Url,
} from '@voucha/test-helpers/aws-emulator-s3'
import { createTestUser } from '@voucha/test-helpers'
import { createOperatorPartitionRaceSchema } from '@voucha/test-helpers/operator-partition-creation-race'
import { createExportRangeRaceTables } from '@voucha/test-helpers/operator-partition-creation-fixtures'
import {
  runExportPartitionOverlap,
  seedReadyPartitionRaceExport,
} from '@voucha/test-helpers/operator-export-lease-race'
import { parseClassifierPartitionRange } from '../../../data-stores/psql/migration-runner/classifier-partition-range.mts'
import { guardAndCreateUserDataRequestRange } from '../../../data-stores/psql/migration-runner/operator-user-data-request-partitions.mts'
import { processSendDataExportReadyEmail } from './data-export-ready.mts'

const awsModule = createRequire(new URL('../../../modules/aws/package.json', import.meta.url))
type SesCommand = Parameters<typeof ses.SESClient.send>[0]
const { VerifyDomainIdentityCommand, GetIdentityVerificationAttributesCommand } = awsModule(
  '@aws-sdk/client-ses',
) as {
  VerifyDomainIdentityCommand: new (input: { Domain: string }) => SesCommand
  GetIdentityVerificationAttributesCommand: new (input: { Identities: string[] }) => SesCommand
}

describe('export ready email during a partition split', () => {
  beforeAll(async () => {
    const domain = 'voucha.ai'
    await ses.SESClient.send(new VerifyDomainIdentityCommand({ Domain: domain }))
    // no-mistakes-disable-next-line forbidden-calls: the SES emulator verifies asynchronously and exposes that transition only through its identity status API.
    await vi.waitFor(
      async () => {
        const result = (await ses.SESClient.send(
          new GetIdentityVerificationAttributesCommand({ Identities: [domain] }),
        )) as { VerificationAttributes?: Record<string, { VerificationStatus?: string }> }
        if (result.VerificationAttributes?.[domain]?.VerificationStatus !== 'Success') {
          throw new Error('The SES emulator has not verified the test domain')
        }
      },
      { timeout: 4_500, interval: 250 },
    )
  })

  it('sends the notification when the request lookup waits for the split', async () => {
    const user = await createTestUser()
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
    vi.stubEnv('SES_SOURCE_EMAIL', 'no-reply@voucha.ai')
    vi.stubEnv('SES_BCC_EMAIL', 'bcc-dev@voucha.ai')
    const sendEmail = vi.spyOn(ses, 'sendEmail')
    try {
      await runExportPartitionOverlap(
        begin,
        'createUserDataRequestRange:restoreAttempts',
        '/* getDataRequestById */',
        query => guardAndCreateUserDataRequestRange(query, range),
        () => processSendDataExportReadyEmail({ userId: user.id }, { requestId: fromId }),
      )
      expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: user.email_address }))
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
