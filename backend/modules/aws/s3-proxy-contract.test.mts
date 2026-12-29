import { S3Client, paginateListObjectsV2 } from '@aws-sdk/client-s3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installS3TestCredentials } from '@voucha/test-helpers/s3-test-environment'
import { AWS_DUALSTACK_CLIENT_CONFIG } from '@vouchington/aws/request-handler'
import { AWS_REGION } from './config.mts'
import { browserS3Url, S3Buckets, S3ImagesClient, S3ImageUploadsClient } from './s3.mts'

describe('S3ImagesClient proxy contract', () => {
  let restoreCredentials: () => void

  beforeEach(() => {
    restoreCredentials = installS3TestCredentials()
  })

  afterEach(() => restoreCredentials())

  it('is not an instanceof S3Client, since the lazy Proxy only implements a get trap', () => {
    expect(S3ImagesClient instanceof S3Client).toBe(false)
  })

  it('a real S3Client instance passes instanceof, proving the check above is meaningful', () => {
    expect(new S3Client({ region: AWS_REGION }) instanceof S3Client).toBe(true)
  })

  it('keeps SDK defaults and browser URLs without the dev preload', async () => {
    for (const client of [S3ImagesClient, S3ImageUploadsClient]) {
      expect(await client.config.region()).toBe(AWS_REGION)
      expect(client.config.forcePathStyle).toBe(false)
      expect(await client.config.useDualstackEndpoint()).toBe(
        AWS_DUALSTACK_CLIENT_CONFIG.useDualstackEndpoint,
      )
    }
    expect(await S3ImageUploadsClient.config.requestChecksumCalculation()).toBe('WHEN_REQUIRED')
    const signed = 'https://uploads.s3.dualstack.us-west-2.amazonaws.com/file'
    expect(browserS3Url(signed)).toBe(signed)
  })

  it('still forwards member access through the get trap', () => {
    expect(typeof S3ImagesClient.send).toBe('function')
    expect(S3ImagesClient.config).toBeDefined()
  })

  it('rejects AWS SDK paginators, since createPaginator() dispatch checks instanceof before every request', async () => {
    const paginator = paginateListObjectsV2(
      { client: S3ImagesClient },
      { Bucket: S3Buckets.images },
    )

    await expect(paginator.next()).rejects.toThrow(/Invalid client/)
  })
})
