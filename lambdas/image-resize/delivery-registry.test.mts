import { describe, expect, it, vi } from 'vitest'
import type { APIGatewayProxyEvent } from 'aws-lambda'
import type { S3Client } from '@aws-sdk/client-s3'
import { createLambdaHandler } from './handler.mts'
import { resolvePlacementS3Key } from './delivery-registry.mts'

describe('resolvePlacementS3Key', () => {
  it('falls back to imageId when no media delivery registry table is configured', async () => {
    const imageId = '019b76da-a800-7000-8000-000000000001'
    await expect(
      resolvePlacementS3Key(
        {
          placementId: '019b76da-a800-7000-8000-000000000002',
          revision: 0,
          imageId,
        },
        {},
      ),
    ).resolves.toBe(imageId)
  })

  it('fetches origin and keys renders using the resolved s3_key instead of imageId', async () => {
    const placementId = '019b76da-a800-7000-8000-000000000010'
    const imageId = '019b76da-a800-7000-8000-000000000011'
    const resolvedKey = `${'a'.repeat(64)}-019b76da-a800-7000-8000-000000000012`
    const fetchImageFromS3 = vi
      .fn()
      .mockResolvedValueOnce({ buffer: Buffer.from('cached'), etag: 'e', contentType: 'image/webp' })
    const resolveS3Key = vi.fn().mockResolvedValue(resolvedKey)
    const handler = createLambdaHandler(
      {
        source: {
          s3_bucket_origin: { bucket: 'origin', region: 'us-west-2' },
          s3_bucket_cache: { bucket: 'cache', region: 'us-west-2' },
          widths: [200],
          qualities: [75],
        },
        sideload: {
          s3_bucket_cache: { bucket: 'cache', region: 'us-west-2' },
          widths: [200],
          qualities: [75],
        },
      },
      {
        createS3Client: () => ({}) as S3Client,
        fetchImageFromS3,
        resolveS3Key,
      },
    )

    const response = await handler({
      path: `/images/placements/${placementId}/2/${imageId}`,
      queryStringParameters: { w: '200', q: '75', f: 'webp' },
      headers: {},
    } as unknown as APIGatewayProxyEvent)

    expect(response.statusCode).toBe(200)
    expect(resolveS3Key).toHaveBeenCalledWith({ placementId, revision: 2, imageId })
    expect(fetchImageFromS3).toHaveBeenCalledWith(expect.anything(), 'cache', expect.stringContaining(`${resolvedKey}--`))
  })
})
