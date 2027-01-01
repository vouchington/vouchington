import { randomBytes, randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from 'vitest'
import { v7 } from 'uuid'
import {
  connectTestOAuthAccount,
  createTestUser,
  generateTestTotpCode,
  insertTestOAuthAccount,
  insertTestTotpAuthenticator,
  overrideDynamicConfigFieldsForTest,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { installEmailDomainDnsMock } from '@voucha/test-helpers/email-domain-dns'
import {
  deleteTestOAuthAuthorizationFixtures,
  insertTestOAuthAuthorization,
} from '@voucha/test-helpers/entities/oauth-authorizations'
import { createTestPasskeyAuthenticator } from '@voucha/test-helpers/entities/passkey-authentication'
import { getActiveTestUserSessions } from '@voucha/test-helpers/entities/user-sessions'
import { createDeviceAndSessionTokens } from '@services/jwt-session'
import { createLoginAttempt } from '@services/mfa/login-attempt'
import { routeRateLimitConfig } from '@services/route-rate-limits/config'
import { createEmailAddressLoginToken } from '@services/users/authentication'
import type { PrivateUser } from '@services/users/types'

function createMfaAttempt(user: PrivateUser) {
  return createLoginAttempt({
    userId: user.id,
    firstFactor: { type: 'email', emailAddress: user.email_address! },
    deviceId: v7(),
    sessionId: v7(),
  })
}

// Each sign-in uses a user agent nobody has stored, so the request looks it up and inserts it.
// That keeps the route's query profile the same whichever test runs first on a fresh database.
describe('sign-in from a first-seen user agent', () => {
  installEmailDomainDnsMock()

  let oldRateLimitConfig: ReturnType<typeof routeRateLimitConfig.getFields>

  beforeEach(() => {
    oldRateLimitConfig = routeRateLimitConfig.getFields()
    overrideDynamicConfigFieldsForTest(routeRateLimitConfig, { enabled: false })
  })

  afterEach(() => {
    overrideDynamicConfigFieldsForTest(routeRateLimitConfig, oldRateLimitConfig)
  })

  it('stores the user agent of a native email sign-in', async () => {
    const user = await createTestUser()
    const userAgent = `first-use-native-email/${randomUUID()}`
    const { token } = await createEmailAddressLoginToken(user.email_address!)

    await createRequest()
      .post('/api/v1/auth/native/email-address/login')
      .set('User-Agent', userAgent)
      .send({ emailAddress: user.email_address, token })
      .expect(200)

    expect(await getActiveTestUserSessions(user.id)).toMatchObject([{ user_agent: userAgent }])
  })

  it('stores the user agent of a sign-in completed with an authenticator code', async () => {
    const user = await createTestUser()
    const userAgent = `first-use-totp/${randomUUID()}`
    await insertTestTotpAuthenticator(user.id, v7())

    await createRequest()
      .post('/api/v1/auth/mfa/totp/verification')
      .set('User-Agent', userAgent)
      .send({ login_attempt_id: await createMfaAttempt(user), code: generateTestTotpCode() })
      .expect(200)

    expect(await getActiveTestUserSessions(user.id)).toMatchObject([{ user_agent: userAgent }])
  })

  it('stores the user agent of a sign-in completed with a passkey', async () => {
    const user = await createTestUser()
    const userAgent = `first-use-mfa-passkey/${randomUUID()}`
    const authenticator = await createTestPasskeyAuthenticator(
      user.id,
      'localhost',
      'http://localhost',
    )
    const attemptId = await createMfaAttempt(user)
    const options = await createRequest()
      .post('/api/v1/auth/mfa/passkeys/authentication/options')
      .set('Host', 'localhost')
      .send({ login_attempt_id: attemptId })
      .expect(200)

    await createRequest()
      .post('/api/v1/auth/mfa/passkeys/authentication/verification')
      .set('Host', 'localhost')
      .set('User-Agent', userAgent)
      .send({
        login_attempt_id: attemptId,
        response: authenticator.createAssertion(options.body.options.challenge, {
          userVerified: true,
        }),
      })
      .expect(200)

    expect(await getActiveTestUserSessions(user.id)).toMatchObject([{ user_agent: userAgent }])
  })

  it('stores the user agent of a completed OAuth authorization', async () => {
    const user = await createTestUser()
    const userAgent = `first-use-oauth-completion/${randomUUID()}`
    const did = v7()
    const sid = v7()
    const { deviceToken, sessionToken } = await createDeviceAndSessionTokens({ did, sid })
    const completionToken = randomBytes(32).toString('base64url')
    const providerUserId = `first-use-${randomUUID()}`
    await insertTestOAuthAccount('facebook', providerUserId, `tests+${providerUserId}@voucha.ai`)
    await connectTestOAuthAccount('facebook', user.id, providerUserId)
    const now = new Date()
    const flowId = await insertTestOAuthAuthorization({
      provider: 'facebook',
      status: 'completed',
      callbackReceivedAt: now,
      completionReadyAt: now,
      completedAt: now,
      deviceId: did,
      sessionId: sid,
      completionToken,
      providerUserId,
      resultKind: 'authenticated',
      resultUserId: user.id,
    })
    onTestFinished(() =>
      deleteTestOAuthAuthorizationFixtures({
        authorizationIds: [flowId],
        facebookUserIds: [providerUserId],
        userIds: [user.id],
      }),
    )

    await createRequest()
      .post(`/api/v1/auth/oauth/authorizations/${flowId}/complete`)
      .set('User-Agent', userAgent)
      .set(
        'Cookie',
        `dt=${deviceToken.token}; st=${sessionToken.token}; oauth_completion=${flowId}.${completionToken}`,
      )
      .send({})
      .expect(200)

    expect(await getActiveTestUserSessions(user.id)).toMatchObject([{ user_agent: userAgent }])
  })
})
