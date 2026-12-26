import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTestUser, overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestPasskeyAuthenticator } from '@voucha/test-helpers/entities/passkey-authentication'
import { getTestUserSessionById } from '@voucha/test-helpers/entities/user-sessions'
import { appAttestationConfig } from '@services/app-attestation'
import { routeRateLimitConfig } from '@services/route-rate-limits/config'

const HOST = 'localhost'
const SWIFT = { 'x-voucha-client': 'swift', 'x-voucha-platform': 'ios' }
const DOTNET = { 'x-voucha-client': 'dotnet', 'x-voucha-platform': 'windows' }

/** Signs in with a real assertion from a synthetic authenticator. */
async function signInWithPasskey(headers: Record<string, string>) {
  const user = await createTestUser()
  const authenticator = await createTestPasskeyAuthenticator(user.id, HOST, `http://${HOST}`)
  const request = createRequest()
  request.set('Host', HOST)
  // A first-seen user agent, so the query profile of this route does not depend on test order.
  const userAgent = `passkey-origin-test/${crypto.randomUUID()}`
  request.set('User-Agent', userAgent)
  for (const [name, value] of Object.entries(headers)) request.set(name, value)
  const options = await request
    .post('/api/v1/auth/passkeys/authentication/options')
    .send({})
    .expect(200)
  const response = await request
    .post('/api/v1/auth/passkeys/authentication/verify')
    .send({
      response: authenticator.createAssertion(options.body.options.challenge, {
        userVerified: true,
      }),
    })
    .expect(200)
  expect(response.body.user).toEqual({ id: user.id })
  const setCookies = response.headers['set-cookie'] as unknown as string[]
  return { body: response.body, cookies: setCookies.map(value => value.split(';')[0]!), userAgent }
}

function mintMemberToken({ cookies, userAgent }: { cookies: string[]; userAgent: string }) {
  return createRequest()
    .post('/api/v1/oauth/native-session-tokens')
    .set('Cookie', cookies)
    .set('User-Agent', userAgent)
    .set('x-voucha-native-mcp-mint', '1')
    .send({ client_app: 'ios' })
}

describe('passkey sign-in session origin', () => {
  let oldRouteConfig: ReturnType<typeof routeRateLimitConfig.getFields>
  let oldAttestationConfig: ReturnType<typeof appAttestationConfig.getFields>

  beforeEach(() => {
    oldRouteConfig = routeRateLimitConfig.getFields()
    oldAttestationConfig = appAttestationConfig.getFields()
    overrideDynamicConfigFieldsForTest(routeRateLimitConfig, { enabled: false })
    overrideDynamicConfigFieldsForTest(appAttestationConfig, {
      request_signing_mode: 'off',
      allow_unattested_native_mcp_mint: true,
    })
  })

  afterEach(() => {
    overrideDynamicConfigFieldsForTest(routeRateLimitConfig, oldRouteConfig)
    overrideDynamicConfigFieldsForTest(appAttestationConfig, oldAttestationConfig)
  })

  it.each([
    ['swift', SWIFT],
    ['dotnet', DOTNET],
  ])('stores a native session for %s, which can get the member token', async (_name, headers) => {
    const login = await signInWithPasskey(headers)

    await expect(getTestUserSessionById(login.body.session.sid)).resolves.toMatchObject({
      authentication_origin: 'native',
    })
    expect(login.cookies).toEqual(
      expect.arrayContaining([`dt=${login.body.dt.token}`, `st=${login.body.st.token}`]),
    )
    await mintMemberToken(login).expect(200)
  })

  it.each([
    ['the web client', {}],
    ['a page that names an app client, with Origin', { ...SWIFT, Origin: `http://${HOST}` }],
    ['a page that names an app client, with Sec-Fetch', { ...SWIFT, 'Sec-Fetch-Mode': 'cors' }],
  ])('stores a web session for %s, which is refused the member token', async (_name, headers) => {
    const login = await signInWithPasskey(headers)

    await expect(getTestUserSessionById(login.body.session.sid)).resolves.toMatchObject({
      authentication_origin: 'web',
    })
    const refused = await mintMemberToken(login)
    expect(refused.status).toBe(403)
    expect(refused.body.message).toBe('Native session required')
  })
})
