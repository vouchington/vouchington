import { createHash, randomBytes } from 'node:crypto'
import { getOAuthResourceUrl } from '../../services/oauth-authorization-server/index.mts'
import { randomTestOAuthRedirectUri } from '../services/oauth-authorization-server/test-support.mts'
import type { createRequest } from './server.mts'

type ConsentOptions = { clientId?: string; scope?: string }
const redirectUris = new Map<string, string>()

/** Registers an app, unless given one, and takes a signed-in member to its consent page. */
export async function beginTestOAuthConsent(
  request: ReturnType<typeof createRequest>,
  { clientId: existing, scope = 'mcp.user:read' }: ConsentOptions = {},
) {
  let clientId = existing
  if (!clientId) {
    const redirectUri = randomTestOAuthRedirectUri()
    const registration = await request
      .post('/register')
      .send({
        client_name: 'Consent confirmation client',
        redirect_uris: [redirectUri],
        scope: 'mcp.user:read mcp.user:write',
      })
      .expect(201)
    clientId = registration.body.client_id as string
    redirectUris.set(clientId, redirectUri)
  }
  const authorization = await request
    .get('/authorize')
    .query({
      client_id: clientId,
      code_challenge: createHash('sha256').update(randomBytes(32)).digest('base64url'),
      code_challenge_method: 'S256',
      redirect_uri: redirectUris.get(clientId),
      resource: getOAuthResourceUrl('user'),
      response_type: 'code',
      scope,
      state: randomBytes(12).toString('base64url'),
    })
    .expect(302)
  const requestId = new URL(authorization.headers.location, 'https://voucha.test').searchParams.get(
    'request_id',
  )
  if (!requestId) throw new Error('Authorization request ID was not returned')
  const route = `/api/v1/oauth/authorization-requests/${requestId}`
  const decide = (decision: 'approve' | 'deny', re_auth_token?: string) =>
    request.post(`${route}/decisions`).send({ decision, re_auth_token })
  return { clientId, route, decide }
}
