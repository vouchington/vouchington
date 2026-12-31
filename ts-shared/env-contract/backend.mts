// ECS injects both markers for staging and production (see ts-shared/deploy-environment).
// JWT and Vertex also validate key material and provider-specific constraints at API boot.
export const REQUIRED_DEPLOYED_API_INPUTS = [
  'ENVIRONMENT',
  'NODE_ENV',
  'IMAGE_ORIGIN',
  'CF_WORKER_SECRET',
  'CLOUDFLARE_TURNSTILE_SECRET_KEY',
  'VOUCHA_SESSION_JWT_PRIVATE_KEYS_B64',
  'VERTEX_PROJECT_ID',
  'VERTEX_PROJECT_NUMBER',
  'VERTEX_LOCATION',
  'VERTEX_BATCH_BUCKET',
  'VERTEX_WIF_POOL_ID',
  'VERTEX_WIF_PROVIDER_ID',
  'VERTEX_SERVICE_ACCOUNT_EMAIL',
] as const

const required = new Set<string>(REQUIRED_DEPLOYED_API_INPUTS)
const platform = new Set([
  'TMPDIR',
  'NODE_OPTIONS',
  'AWS_REGION',
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_SESSION_TOKEN',
  'AWS_DEFAULT_REGION',
  'ECS_CONTAINER_METADATA_URI_V4',
])

/** Optional means the API can boot without it. Feature activation may still require it. */
export function classifyDeployedApiInput({
  name,
  runtimeSurfaces,
  readers,
}: {
  name: string
  runtimeSurfaces: readonly string[]
  readers: readonly string[]
}): 'required' | 'optional' | 'platform' | 'worker' | undefined {
  if (required.has(name)) return 'required'
  if (platform.has(name)) return 'platform'
  if (runtimeSurfaces.some(surface => surface.startsWith('ecs-backend-'))) return 'optional'
  // API producers share the GlideMQ command client with workers. Staging also
  // reads the queue class through the pool environment to select API pool sizes.
  if (
    name === 'WORKER_QUEUE_REQUEST_TIMEOUT_MS' ||
    name === 'WORKER_QUEUE_INFLIGHT_REQUESTS_LIMIT' ||
    (name === 'WORKER_QUEUE_CLASS' && runtimeSurfaces.includes('ecs-worker-environment')) ||
    readers.some(
      path => path.startsWith('backend/api/') || path.startsWith('backend/entrypoints/api/'),
    )
  )
    return 'optional'
  if (runtimeSurfaces.some(surface => surface.startsWith('ecs-worker-'))) return 'worker'
  const backend = readers.filter(
    path =>
      path.startsWith('backend/') &&
      !path.startsWith('backend/scripts/') &&
      !path.startsWith('backend/test-helpers/'),
  )

  if (!backend.length) return undefined
  if (name.startsWith('WORKER_')) return 'worker'
  return backend.every(
    path =>
      path.startsWith('backend/workers/') ||
      path.startsWith('backend/worker-runtime/') ||
      path.startsWith('backend/entrypoints/worker-'),
  )
    ? 'worker'
    : 'optional'
}
