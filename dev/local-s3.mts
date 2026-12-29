import { createHash } from 'node:crypto'
import { Agent } from 'node:https'
import { basename, join } from 'node:path'

export const runtimeDir = join(import.meta.dirname, '../.local/dev-servers')
export const containerPrefix = `voucha-s3-${createHash('sha256').update(runtimeDir).digest('hex').slice(0, 20)}`
export const connectionFile = join(runtimeDir, 's3.json')
export const buckets = {
  IMAGES: 'local-images',
  IMAGE_UPLOADS: 'local-image-uploads',
  SITEMAPS: 'local-sitemaps',
  RENDERS: 'local-renders',
  ASSETS: 'local-assets',
  CRAWLS: 'local-crawls',
  USER_EXPORTS: 'local-user-exports',
  QUARANTINE: 'local-quarantine',
}

/** DynamoDB and CloudFront stand-ins. Lambda@Edge reads the registry from us-east-1. */
export const mediaDelivery = {
  table: 'local-media-delivery-registry',
  region: 'us-east-1',
  distributionComment: 'voucha-local-media-delivery',
}

export function isOwnerCommand(executable: string, command: string, owner: string) {
  const name = basename(executable)
  if (name !== 'node' && name !== 'nodejs') return false
  return command.endsWith('\0') ? command.endsWith(`\0${owner}\0`) : command.endsWith(` ${owner}`)
}

export function assertLocal(env: NodeJS.ProcessEnv) {
  if (
    [env.NODE_ENV, env.ENVIRONMENT].some(
      value => value && value !== 'development' && value !== 'test',
    ) ||
    env.LOCAL_S3 === 'real'
  ) {
    throw new Error('Local S3 requires a development environment')
  }
}

export type Connection = {
  endpoint: string
  caPem: string
  accessKeyId: string
  secretAccessKey: string
}

export type MediaConnection = Connection & { mediaDistributionId: string }

export function clientOptions(connection: Connection) {
  const { endpoint, caPem, accessKeyId, secretAccessKey } = connection
  if (
    !/^https:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/u.test(endpoint) ||
    ![caPem, accessKeyId, secretAccessKey].every(value => typeof value === 'string' && value.trim())
  ) {
    throw new Error('Incomplete local S3 connection')
  }
  return {
    region: 'us-west-2',
    endpoint,
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
    requestHandler: { httpsAgent: new Agent({ ca: caPem }) },
  }
}

export function relayPath(method: string | undefined, target: string, accessKeyId: string) {
  const bucket =
    method === 'PUT' ? buckets.IMAGE_UPLOADS : method === 'GET' ? buckets.USER_EXPORTS : undefined
  const [path] = target.split('?')
  if (!bucket || !path?.startsWith(`/${bucket}/`)) return false
  try {
    const parts = path
      .slice(1)
      .split('/')
      .map(part => decodeURIComponent(part))
    if (
      parts.some(
        part =>
          !part || part === '.' || part === '..' || part.includes('\0') || /[/\\%]/u.test(part),
      )
    )
      return false
    const url = new URL(target, 'http://localhost')
    return (
      url.pathname === path &&
      !url.hash &&
      url.searchParams.get('X-Amz-Algorithm') === 'AWS4-HMAC-SHA256' &&
      url.searchParams.get('X-Amz-Credential')?.split('/')[0] === accessKeyId &&
      !url.searchParams.has('X-Amz-Security-Token') &&
      ['Algorithm', 'Credential', 'Signature', 'Date', 'Expires', 'SignedHeaders'].every(field => {
        const values = url.searchParams.getAll(`X-Amz-${field}`)
        return values.length === 1 && values[0]
      })
    )
  } catch {
    return false
  }
}

// Seed and maintenance commands import the bucket table without starting servers.
// Pin S3 before emitting any names. Only the service preload supplies a live endpoint.
const closedEndpoint = 'https://127.0.0.1:1'
if (import.meta.main && process.argv[2] === '--clear') {
  // Shell-only cleanup. Keep the guard in place until all synthetic names are gone.
  console.log(`case "\${AWS_ENDPOINT_URL_S3:-}" in ${closedEndpoint})`)
  for (const [name, value] of Object.entries(buckets)) {
    const key = `S3_BUCKET_${name}`
    console.log(`  case "\${${key}:-}" in ${value}) unset ${key} ;; esac`)
  }
  console.log('  case "${LOCAL_S3:-}" in emulator) unset LOCAL_S3 ;; esac')
  console.log('  unset AWS_ENDPOINT_URL_S3 AWS_IGNORE_CONFIGURED_ENDPOINT_URLS ;;')
  console.log('esac')
} else if (import.meta.main) {
  console.log('export AWS_IGNORE_CONFIGURED_ENDPOINT_URLS=false')
  console.log(`export AWS_ENDPOINT_URL_S3=${closedEndpoint}`)
  for (const [name, value] of Object.entries(buckets))
    console.log(`export S3_BUCKET_${name}=${value}`)
}
