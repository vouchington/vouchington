import { describe, expect, it } from 'vitest'
import type { EnvironmentConfig } from './config.mts'
import { normalizeS3Request } from './handler-normalize.mts'
import { parseRouterRequest } from './request/index.mts'

const CONFIG: EnvironmentConfig = {
  s3_bucket_origin: { bucket: 'origin', region: 'us-west-2' },
  s3_bucket_cache: { bucket: 'cache', region: 'us-west-2' },
  widths: [100, 200],
  qualities: [75, 85, 95],
}

function normalize(params: Record<string, string>) {
  const request = parseRouterRequest({
    path: '/images/placements/00000000-0000-7000-8000-000000000001/0/00000000-0000-7000-8000-000000000002',
    queryStringParameters: { f: 'webp', ...params },
    headers: {},
  } as unknown as Parameters<typeof parseRouterRequest>[0])
  if (request.type !== 's3') throw new Error('Expected an S3 request')
  return normalizeS3Request(request, CONFIG)
}

describe('normalizeS3Request', () => {
  it.each([
    ['1', 75],
    ['84', 75],
    ['85', 85],
    ['94', 85],
    ['100', 95],
  ])('snaps quality %s to %i', (q, quality) => {
    expect(normalize({ w: '200', q }).quality).toBe(quality)
  })

  it('gives requests that differ only in unknown parameters one stored render', () => {
    const { cacheKey } = normalize({ w: '200' })
    expect(normalize({ w: '200', h: '10', l: '1', p: '1' }).cacheKey).toBe(cacheKey)
  })
})
