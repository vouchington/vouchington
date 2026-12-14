import { apiEgressProxyTransport } from '../backend/modules/api-egress-proxy/index.mts'
import { federationCredentialsProvider } from '../backend/modules/aws/federation-credentials.mts'
import { createFakeGoogleHandler } from './fake-vertex-google.mts'

const FAKE_VERTEX_ENVIRONMENT = {
  VERTEX_LOCATION: 'us',
  VERTEX_PROJECT_ID: 'local-fake-vertex',
  VERTEX_PROJECT_NUMBER: '123456',
  VERTEX_WIF_POOL_ID: 'local-fake-pool',
  VERTEX_WIF_PROVIDER_ID: 'local-fake-provider',
  VERTEX_SERVICE_ACCOUNT_EMAIL: 'embeddings@example.iam.gserviceaccount.com',
  VERTEX_BATCH_BUCKET: 'local-fake-embeddings',
} as const

const DEPLOYED_ENVS = new Set(['production', 'staging'])

/** True when `NODE_ENV` or `ENVIRONMENT` is staging or production; fake Vertex must stay off there. */
export function isFakeVertexForbidden(env: NodeJS.ProcessEnv = process.env): boolean {
  const nodeEnv = env.NODE_ENV?.trim().toLowerCase()
  const deployEnv = env.ENVIRONMENT?.trim().toLowerCase()
  return (
    (nodeEnv !== undefined && DEPLOYED_ENVS.has(nodeEnv)) ||
    (deployEnv !== undefined && DEPLOYED_ENVS.has(deployEnv))
  )
}

/** True when any `VERTEX_*` variable is already populated in `env`. */
export function hasConfiguredVertexEnvironment(env: NodeJS.ProcessEnv = process.env): boolean {
  return Object.entries(env).some(
    ([key, value]) => key.startsWith('VERTEX_') && Boolean(value?.trim()),
  )
}

/**
 * Answers online and batch Vertex embedding traffic in-process; every other route is untouched.
 * Throws in deployed environments (`staging` or `production`).
 */
export function installFakeVertex(
  env: NodeJS.ProcessEnv = process.env,
  textResponse?: (key?: string) => unknown,
  intercept?: (response: Response, url: URL, method: string) => Response,
): () => void {
  if (isFakeVertexForbidden(env)) {
    throw new Error('Fake Vertex must not activate in a deployed environment')
  }
  const trackedKeys = Object.keys(FAKE_VERTEX_ENVIRONMENT)
  const previousEnv = new Map<string, string | undefined>(trackedKeys.map(key => [key, env[key]]))
  for (const [key, value] of Object.entries(FAKE_VERTEX_ENVIRONMENT)) env[key] = value

  const originalGetCredentials = federationCredentialsProvider.getCredentials
  federationCredentialsProvider.getCredentials = async () => ({
    accessKeyId: 'local-fake-federation-access-key-id',
    secretAccessKey: 'local-fake-federation-secret-access-key',
  })

  const handleFake = createFakeGoogleHandler(
    FAKE_VERTEX_ENVIRONMENT.VERTEX_PROJECT_ID,
    textResponse,
  )
  const originalGetRoutedFetch = apiEgressProxyTransport.getRoutedFetch
  apiEgressProxyTransport.getRoutedFetch = (route, profile) => {
    const routed = originalGetRoutedFetch(route, profile)
    if (route !== 'gemini_embeddings_enabled') return routed
    return async (input, init) => {
      const response = await handleFake(input, init)
      if (!response) return routed(input, init)
      return (
        intercept?.(
          response,
          new URL(input instanceof Request ? input.url : String(input)),
          init?.method ?? 'GET',
        ) ?? response
      )
    }
  }

  return () => {
    federationCredentialsProvider.getCredentials = originalGetCredentials
    apiEgressProxyTransport.getRoutedFetch = originalGetRoutedFetch
    for (const [key, prior] of previousEnv) {
      if (prior === undefined) Reflect.deleteProperty(env, key)
      else env[key] = prior
    }
  }
}

/** Installs the in-process fake Vertex only in non-deployed environments with no `VERTEX_*` configured. */
export function installFakeVertexIfUnconfigured(
  env: NodeJS.ProcessEnv = process.env,
): (() => void) | null {
  if (isFakeVertexForbidden(env) || hasConfiguredVertexEnvironment(env)) return null
  return installFakeVertex(env)
}
