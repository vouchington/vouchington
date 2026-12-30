import { describe, expect, it, vi } from 'vitest'
import type { APIGatewayProxyEvent } from 'aws-lambda'
import type { S3Client } from '@aws-sdk/client-s3'
import { createLambdaHandler, type LambdaHandlerDependencies } from './handler.mts'
import { renderOgImage } from './og/render.mts'
import { resolvePlacementS3Key } from './delivery-registry.mts'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { S3OperationError } from './errors.mts'

describe('resolvePlacementS3Key', () => {
  it('throws a 500 configuration error when no media delivery registry table or region is configured', async () => {
    await expect(
      resolvePlacementS3Key(
        {
          placementId: '019b76da-a800-7000-8000-000000000002',
          revision: 0,
          imageId: '019b76da-a800-7000-8000-000000000001',
        },
        {},
      ),
    ).rejects.toMatchObject({
      statusCode: 500,
      message: 'Media delivery registry is not configured',
    })
  })

  it('returns no-store on 500 configuration errors and 404 missing records from the handler', async () => {
    const placementId = '019b76da-a800-7000-8000-000000000010'
    const imageId = '019b76da-a800-7000-8000-000000000011'
    const config = {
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
    }
    const event = {
      path: `/images/placements/${placementId}/2/${imageId}`,
      queryStringParameters: { w: '200', q: '75', f: 'webp' },
      headers: {},
    } as unknown as APIGatewayProxyEvent

    const missingConfigHandler = createLambdaHandler(config, {
      createS3Client: () => ({}) as S3Client,
      resolveS3Key: vi
        .fn<LambdaHandlerDependencies['resolveS3Key']>()
        .mockRejectedValue(new S3OperationError('Media delivery registry is not configured', 500)),
    })
    const configResponse = await missingConfigHandler(event)
    expect(configResponse.statusCode).toBe(500)
    expect(configResponse.headers?.['Cache-Control']).toBe('no-store')

    const missingRecordHandler = createLambdaHandler(config, {
      createS3Client: () => ({}) as S3Client,
      resolveS3Key: vi
        .fn<LambdaHandlerDependencies['resolveS3Key']>()
        .mockRejectedValue(new S3OperationError(`Image not found: ${imageId}`, 404)),
    })
    const notFoundResponse = await missingRecordHandler(event)
    expect(notFoundResponse.statusCode).toBe(404)
    expect(notFoundResponse.headers?.['Cache-Control']).toBe('no-store')
  })

  it('fetches origin and keys renders using the resolved s3_key instead of imageId', async () => {
    const placementId = '019b76da-a800-7000-8000-000000000010'
    const imageId = '019b76da-a800-7000-8000-000000000011'
    const resolvedKey = `${'a'.repeat(64)}-019b76da-a800-7000-8000-000000000012`
    const fetchImageFromS3 = vi
      .fn<LambdaHandlerDependencies['fetchImageFromS3']>()
      .mockResolvedValueOnce({
        buffer: Buffer.from('cached'),
        etag: 'e',
        contentType: 'image/webp',
      })
    const resolveS3Key = vi
      .fn<LambdaHandlerDependencies['resolveS3Key']>()
      .mockResolvedValue(resolvedKey)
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
    expect(fetchImageFromS3).toHaveBeenCalledWith(
      expect.anything(),
      'cache',
      expect.stringContaining(`${resolvedKey}--`),
    )
  })

  it('renders an allowed OG landing card without avatar and non-cacheable when s3_key is missing', async () => {
    const fetchImageFromS3 = vi.fn<LambdaHandlerDependencies['fetchImageFromS3']>()
    const rendered = await renderOgImage(
      {
        type: 'landing',
        displayName: 'Test User',
        username: 'testuser',
        topCategories: [],
        dependencies: [
          {
            placementId: '019b76da-a800-7000-8000-000000000020',
            revision: 0,
            imageId: '019b76da-a800-7000-8000-000000000021',
          },
        ],
      },
      {
        s3_bucket_origin: { bucket: 'origin', region: 'us-west-2' },
        s3_bucket_cache: { bucket: 'cache', region: 'us-west-2' },
        widths: [200],
        qualities: [75],
      },
      {
        createS3Client: () => ({}) as S3Client,
        fetchImageFromS3,
        authorizeDependencies: async () => ({ states: ['allow'], cacheable: true }),
      },
    )

    expect(rendered.cacheable).toBe(false)
    expect(fetchImageFromS3).not.toHaveBeenCalled()
    expect(rendered.png.byteLength).toBeGreaterThan(0)
  })

  it('maps a DynamoDB lookup timeout to a retryable 503 with no-store', async () => {
    const timeoutErr = Object.assign(new Error('The operation was aborted due to timeout'), {
      name: 'TimeoutError',
    })
    const spy = vi.spyOn(DynamoDBClient.prototype, 'send').mockRejectedValueOnce(timeoutErr)
    try {
      await expect(
        resolvePlacementS3Key(
          {
            placementId: '019b76da-a800-7000-8000-000000000030',
            revision: 0,
            imageId: '019b76da-a800-7000-8000-000000000031',
          },
          {
            MEDIA_DELIVERY_REGISTRY_TABLE: 'registry-table',
            MEDIA_DELIVERY_REGISTRY_REGION: 'us-west-2',
          },
        ),
      ).rejects.toMatchObject({
        statusCode: 503,
        message: 'Media delivery registry timed out',
      })
    } finally {
      spy.mockRestore()
    }
  })

  it('passes on a registry error that is not a timeout', async () => {
    const denied = Object.assign(new Error('not authorized'), { name: 'AccessDeniedException' })
    const spy = vi.spyOn(DynamoDBClient.prototype, 'send').mockRejectedValueOnce(denied)
    try {
      await expect(
        resolvePlacementS3Key(
          { placementId: 'placement', revision: 0, imageId: 'image' },
          {
            MEDIA_DELIVERY_REGISTRY_TABLE: 'registry-table',
            MEDIA_DELIVERY_REGISTRY_REGION: 'us-west-2',
          },
        ),
      ).rejects.toBe(denied)
    } finally {
      spy.mockRestore()
    }
  })
})
