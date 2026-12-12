import { federationCredentialsProvider } from '@modules/aws/federation-credentials'
import { AwsClient } from 'google-auth-library'
import { apiEgressProxyTransport } from '@modules/api-egress-proxy'

let cachedToken: { token: string; expiresAt: number } | undefined
let tokenRefresh: Promise<{ token: string; expiresAt: number }> | undefined

export function requireVertexEnvironment(name: string): string {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`${name} is required for Vertex AI`)
  return value
}

const CLOUD_PLATFORM_SCOPE = 'https://www.googleapis.com/auth/cloud-platform'
const AWS_SUBJECT_TOKEN_TYPE = 'urn:ietf:params:aws:token-type:aws4_request'
const VERTEX_REQUIRED_ENVIRONMENT = [
  'VERTEX_PROJECT_ID',
  'VERTEX_PROJECT_NUMBER',
  'VERTEX_BATCH_BUCKET',
  'VERTEX_WIF_POOL_ID',
  'VERTEX_WIF_PROVIDER_ID',
  'VERTEX_SERVICE_ACCOUNT_EMAIL',
] as const

/** Fails fast on a missing or invalid `VERTEX_*` input; API and worker boot call it when deployed. */
export function assertVertexEnvironment(): void {
  wifConfig()
  for (const name of VERTEX_REQUIRED_ENVIRONMENT) requireVertexEnvironment(name)
}

function wifConfig(): { audience: string; impersonationUrl: string } {
  if (requireVertexEnvironment('VERTEX_LOCATION') !== 'us')
    throw new Error('VERTEX_LOCATION must be us')
  const projectNumber = requireVertexEnvironment('VERTEX_PROJECT_NUMBER')
  const pool = requireVertexEnvironment('VERTEX_WIF_POOL_ID')
  const provider = requireVertexEnvironment('VERTEX_WIF_PROVIDER_ID')
  const serviceAccount = requireVertexEnvironment('VERTEX_SERVICE_ACCOUNT_EMAIL')
  return {
    audience: `//iam.googleapis.com/projects/${projectNumber}/locations/global/workloadIdentityPools/${pool}/providers/${provider}`,
    impersonationUrl: `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(serviceAccount)}:generateAccessToken`,
  }
}

// Only signs the AWS subject token; the STS and IAM exchange is done by hand below.
function createSubjectTokenSigner(audience: string): AwsClient {
  return new AwsClient({
    audience,
    subject_token_type: AWS_SUBJECT_TOKEN_TYPE,
    aws_security_credentials_supplier: {
      async getAwsRegion() {
        return (
          process.env.AWS_REGION?.trim() || process.env.AWS_DEFAULT_REGION?.trim() || 'us-west-2'
        )
      },
      async getAwsSecurityCredentials() {
        // AWS's chain supports ECS task-role credentials, including expiring session tokens.
        const identity = await federationCredentialsProvider.getCredentials()
        return {
          accessKeyId: identity.accessKeyId,
          secretAccessKey: identity.secretAccessKey,
          token: identity.sessionToken,
        }
      },
    },
  })
}

export async function getVertexAccessToken(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.token
  tokenRefresh ??= exchangeAwsIdentity().finally(() => {
    tokenRefresh = undefined
  })
  cachedToken = await tokenRefresh
  return cachedToken.token
}

/* no-mistakes: integration=google */
async function exchangeAwsIdentity(): Promise<{ token: string; expiresAt: number }> {
  const signal = AbortSignal.timeout(30_000)
  const { audience, impersonationUrl } = wifConfig()
  const subjectToken = await untilAborted(
    createSubjectTokenSigner(audience).retrieveSubjectToken(),
    signal,
  )
  const providerFetch = apiEgressProxyTransport.getRoutedFetch('gemini_embeddings_enabled')
  // Keep both STS and IAM on the provider transport. AwsClient's built-in refresh builds its
  // own STS transporter outside it, so it only signs the subject token here.
  const sts = await providerFetch('https://sts.googleapis.com/v1/token', {
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
      audience,
      requested_token_type: 'urn:ietf:params:oauth:token-type:access_token',
      subject_token_type: AWS_SUBJECT_TOKEN_TYPE,
      subject_token: subjectToken,
      scope: CLOUD_PLATFORM_SCOPE,
    }).toString(),
  })
  if (!sts.ok) {
    await sts.body?.cancel()
    throw new Error(`Google STS authentication failed (${sts.status})`)
  }
  const identity = (await sts.json()) as { access_token?: string }
  if (!identity.access_token) throw new Error('Google STS returned no access token')
  const iam = await providerFetch(impersonationUrl, {
    method: 'POST',
    signal,
    headers: {
      authorization: `Bearer ${identity.access_token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      scope: [CLOUD_PLATFORM_SCOPE],
      lifetime: '3600s',
    }),
  })
  if (!iam.ok) {
    await iam.body?.cancel()
    throw new Error(`Google IAM authentication failed (${iam.status})`)
  }
  const result = (await iam.json()) as { accessToken?: string; expireTime?: string }
  const expiresAt = Date.parse(result.expireTime ?? '')
  if (!result.accessToken || !Number.isFinite(expiresAt))
    throw new Error('Google IAM returned an invalid access token')
  return { token: result.accessToken, expiresAt }
}

/** Vertex API v1 base URL for the `us` multi-region; online and batch calls share it. */
export const VERTEX_API_BASE_URL = 'https://aiplatform.us.rep.googleapis.com/v1'

/** Authentication failed before a potentially billable model request was sent. */
export class VertexAuthenticationError extends Error {}

/** The operation owns response validation and billing classification. Never retry a model POST. */
/* no-mistakes: integration=vertex */
export async function vertexRequest(
  model: string,
  operation: 'embedContent' | 'generateContent',
  body: unknown,
  signal: AbortSignal,
): Promise<Response> {
  let project: string
  let token: string
  try {
    project = requireVertexEnvironment('VERTEX_PROJECT_ID')
    token = await accessTokenUntilAborted(signal)
  } catch (err) {
    signal.throwIfAborted()
    throw new VertexAuthenticationError(
      err instanceof Error ? err.message : 'Vertex authentication failed',
      { cause: err },
    )
  }
  const path = `projects/${encodeURIComponent(project)}/locations/us/publishers/google/models/${encodeURIComponent(model)}:${operation}`
  const providerFetch = apiEgressProxyTransport.getRoutedFetch(
    'gemini_embeddings_enabled',
    operation === 'generateContent' ? 'long-running' : undefined,
  )
  return providerFetch(`${VERTEX_API_BASE_URL}/${path}`, {
    method: 'POST',
    redirect: 'error',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
}

export async function accessTokenUntilAborted(signal: AbortSignal): Promise<string> {
  signal.throwIfAborted()
  return untilAborted(getVertexAccessToken(), signal)
}

function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const onAbort = () =>
      reject(
        signal.reason instanceof Error
          ? signal.reason
          : new Error('Vertex request aborted', { cause: signal.reason }),
      )
    signal.addEventListener('abort', onAbort, { once: true })
    void promise
      .then(resolve)
      .finally(() => signal.removeEventListener('abort', onAbort))
      .catch(reject)
  })
}
