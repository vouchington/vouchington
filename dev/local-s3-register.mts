import { readFileSync } from 'node:fs'
import {
  assertLocal,
  buckets,
  clientOptions,
  connectionFile,
  mediaDelivery,
  type MediaConnection,
} from './local-s3.mts'

assertLocal(process.env)
const connection = JSON.parse(readFileSync(connectionFile, 'utf8')) as MediaConnection
const options = clientOptions(connection)
for (const [name, value] of Object.entries(buckets)) process.env[`S3_BUCKET_${name}`] = value
if (!connection.mediaDistributionId) throw new Error('Incomplete local media delivery connection')
// Publish to the emulator's registry, over any developer settings for a real one.
process.env.MEDIA_DELIVERY_REGISTRY_PUBLICATION_ENABLED = 'true'
process.env.MEDIA_DELIVERY_REGISTRY_TABLE = mediaDelivery.table
process.env.MEDIA_DELIVERY_REGISTRY_REGION = mediaDelivery.region
process.env.MEDIA_DELIVERY_CLOUDFRONT_DISTRIBUTION_ID = connection.mediaDistributionId
const { endpoint, credentials, requestHandler } = options
Object.defineProperty(globalThis, 'vouchaLocalMediaDelivery', {
  value: {
    dynamoDb: { endpoint, credentials, requestHandler, region: mediaDelivery.region },
    cloudFront: { endpoint, credentials, requestHandler, region: options.region },
  },
})
const origin = process.env.CF_WORKER_ROUTE
if (!origin || !/^https?:\/\/localhost:\d+$/u.test(origin))
  throw new Error('Missing local Worker origin')
Object.defineProperty(globalThis, 'vouchaLocalS3', {
  value: {
    options,
    browserUrl(signed: string) {
      const url = new URL(signed)
      if (url.origin !== options.endpoint) throw new Error('Unexpected local S3 endpoint')
      return `${origin}/__local/s3${url.pathname}${url.search}`
    },
  },
})
