import { S3Client, type S3ClientConfig } from '@aws-sdk/client-s3'
import type { S3BucketConfig } from '../config.mts'

// Cache S3 clients to reuse connections across Lambda invocations
const clientCache = new Map<string, S3Client>()

function getCacheKey(config: S3BucketConfig): string {
  return `${config.bucket}:${config.region}`
}

export function createS3Client(config: S3BucketConfig): S3Client {
  const cacheKey = getCacheKey(config)

  let client = clientCache.get(cacheKey)
  if (!client) {
    // Only the local emulator preload supplies explicit credentials. LOCAL_S3=real
    // uses the SDK default chain, as does Lambda so execution role credentials rotate.
    const local = (
      globalThis as typeof globalThis & { vouchaLocalS3?: { options: S3ClientConfig } }
    ).vouchaLocalS3
    client = new S3Client(local?.options ?? { region: config.region })
    clientCache.set(cacheKey, client)
  }

  return client
}
