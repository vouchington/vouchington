import { readFileSync } from 'node:fs'
import {
  assertLocal,
  buckets,
  clientOptions,
  connectionFile,
  type Connection,
} from './local-s3.mts'

assertLocal(process.env)
const connection = JSON.parse(readFileSync(connectionFile, 'utf8')) as Connection
const options = clientOptions(connection)
for (const [name, value] of Object.entries(buckets)) process.env[`S3_BUCKET_${name}`] = value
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
