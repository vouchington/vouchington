import { createHash } from 'node:crypto'
import { apiEgressProxyTransport } from '../../backend/modules/api-egress-proxy/index.mts'
import { EMBEDDING_DIMENSION } from '../../backend/services/embeddings/config.mts'

// The Playwright stack has no Google Cloud project, so semantic search (the topic similarity
// panels) needs a stand-in for the Vertex embedding call and the AWS-to-Google token exchange.
// The vector is derived from the request body: stable per query, no semantics.
function fakeEmbedding(seed: string): number[] {
  const values: number[] = []
  for (let block = 0; values.length < EMBEDDING_DIMENSION; block += 1) {
    const digest = createHash('sha256').update(seed).update(String(block)).digest()
    for (const byte of digest) values.push(byte / 255 - 0.5)
  }
  const vector = values.slice(0, EMBEDDING_DIMENSION)
  const norm = Math.hypot(...vector)
  return vector.map(value => value / norm)
}

function fakeGoogleResponse(url: URL, body: string): Response | undefined {
  if (url.origin === 'https://sts.googleapis.com' && url.pathname === '/v1/token')
    return Response.json({ access_token: 'playwright-federated-token', token_type: 'Bearer' })
  if (
    url.origin === 'https://iamcredentials.googleapis.com' &&
    url.pathname.endsWith(':generateAccessToken')
  )
    return Response.json({
      accessToken: 'playwright-vertex-token',
      expireTime: '2099-01-01T00:00:00Z',
    })
  if (
    url.origin === 'https://aiplatform.us.rep.googleapis.com' &&
    url.pathname.endsWith(':embedContent')
  )
    return Response.json({ embedding: { values: fakeEmbedding(body) } })
  return undefined
}

/** Answers Vertex embedding traffic in-process; every other provider route is untouched. */
export function installFakeVertex(): void {
  const environment = {
    VERTEX_LOCATION: 'us',
    VERTEX_PROJECT_ID: 'playwright-project',
    VERTEX_PROJECT_NUMBER: '123456',
    VERTEX_WIF_POOL_ID: 'playwright-pool',
    VERTEX_WIF_PROVIDER_ID: 'playwright-provider',
    VERTEX_SERVICE_ACCOUNT_EMAIL: 'embeddings@playwright-project.iam.gserviceaccount.com',
    VERTEX_BATCH_BUCKET: 'playwright-embeddings',
  }
  for (const [key, value] of Object.entries(environment)) process.env[key] = value
  // The federation signer reads the default AWS chain locally; it never reaches AWS here.
  process.env.AWS_ACCESS_KEY_ID ??= 'playwright-fake-federation-access-key-id'
  process.env.AWS_SECRET_ACCESS_KEY ??= 'playwright-fake-federation-secret-access-key'

  // createProxyRoutedDispatchers returns closures, so the original needs no receiver.
  const { getRoutedFetch } = apiEgressProxyTransport
  apiEgressProxyTransport.getRoutedFetch = (route, profile) => {
    const routed = getRoutedFetch(route, profile)
    if (route !== 'gemini_embeddings_enabled') return routed
    return async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      const fake = fakeGoogleResponse(url, typeof init?.body === 'string' ? init.body : '')
      return fake ?? routed(input, init)
    }
  }
}
