import { searchRecentlyViewed, upsertRecentlyViewed } from '@services/recently-viewed'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { installEmailDomainDnsMock } from '@voucha/test-helpers/email-domain-dns'
import { nextTestRequestIp, request } from '@voucha/test-helpers/api/server'
import { createNativeRequest as createRequest } from '@voucha/test-helpers/native-api-request'
import {
  createUniqueTestEmail,
  createTestUser,
  suspendTestUser,
  unsuspendTestUser,
  overrideDynamicConfigFieldsForTest,
} from '@voucha/test-helpers'

import { createDeviceAndSessionTokens } from '@services/jwt-session'
import { isUuidv7 as isUUIDv7 } from '@vouchington/session-jwt'
import {
  legacyUuidV4,
  signLegacyDeviceJwt,
  signLegacySessionJwt,
} from '@voucha/test-helpers/services/jwt-session/index'
import { createEmailAddressLoginToken } from '@services/users/authentication'
import { assertEmailTokenVerificationAllowed } from '@services/users/email-auth-rate-limits'
import { sanitizeEmailAddress } from '@services/email-address-validator'
import { routeRateLimitConfig } from '@services/route-rate-limits/config'
import { v7 } from 'uuid'

describe('Email Address Authentication Routes', () => {
  installEmailDomainDnsMock()

  let deviceToken: string
  let sessionToken: string
  let anonymousSessionId: string
  let originalRouteRateLimitConfig: ReturnType<typeof routeRateLimitConfig.getFields>

  beforeEach(async () => {
    vi.clearAllMocks()
    originalRouteRateLimitConfig = routeRateLimitConfig.getFields()
    overrideDynamicConfigFieldsForTest(routeRateLimitConfig, { enabled: false })

    const did = v7()
    const sid = v7()
    const tokens = await createDeviceAndSessionTokens({ did, sid })
    anonymousSessionId = sid
    deviceToken = tokens.deviceToken.token
    sessionToken = tokens.sessionToken.token
  })

  afterEach(async () => {
    overrideDynamicConfigFieldsForTest(routeRateLimitConfig, originalRouteRateLimitConfig)
  })

  describe('POST /api/v1/auth/email-address/login', () => {
    beforeEach(() => {
      vi.clearAllMocks()
    })

    it('lets a suspended existing user sign in', async () => {
      const user = await createTestUser()
      await suspendTestUser(user.id)
      try {
        const emailAddress = user.email_address!
        const { token } = await createEmailAddressLoginToken(emailAddress)
        const response = await createRequest()
          .post('/api/v1/auth/email-address/login')
          .send({ emailAddress, token, dt: deviceToken, st: sessionToken })
          .expect(200)

        expect(response.body.uid).toBe(user.id)
        expect(response.body.user.suspended_at).toBeTruthy()
        expect(response.body.st.payload.uid).toBe(user.id)
      } finally {
        await unsuspendTestUser(user.id)
      }
    })

    it('logs in with the token field and returns session payload', async () => {
      const req = createRequest()
      const emailAddress = createUniqueTestEmail('login')
      const { token } = await createEmailAddressLoginToken(emailAddress)

      const withToken = await req
        .post('/api/v1/auth/email-address/login')
        .send({
          emailAddress,
          token,
          dt: deviceToken,
          st: sessionToken,
        })
        .expect(200)

      expect(withToken.body.user).toBeDefined()
      expect(withToken.body.did).toBe(withToken.body.st.payload.did)
      expect(withToken.body.uid).toBe(withToken.body.user.id)
      expect(withToken.body.session.uid).toBe(withToken.body.uid)
      expect(withToken.body.sid).toBe(withToken.body.session.sid)
      expect(withToken.body.session.sid).not.toBe(anonymousSessionId)
      expect(withToken.body.st.payload.uid).toBe(withToken.body.uid)
      expect(withToken.body.sid).toBe(withToken.body.st.payload.sid)
      expect(withToken.body.st.payload.sid).not.toBe(anonymousSessionId)
    })

    it.each([false, true])(
      'carries anonymous views through session rotation with GPC=%s',
      async gpc => {
        const user = await createTestUser()
        const emailAddress = user.email_address!
        const { token } = await createEmailAddressLoginToken(emailAddress)
        const topic = v7()
        await upsertRecentlyViewed('topic', topic, anonymousSessionId, null)
        await createRequest()
          .post('/api/v1/auth/email-address/login')
          .set('Sec-GPC', gpc ? '1' : '0')
          .send({ emailAddress, token, dt: deviceToken, st: sessionToken })
          .expect(200)

        expect(await searchRecentlyViewed('topic', null, user.id)).toEqual(gpc ? [] : [topic])
        expect(await searchRecentlyViewed('topic', anonymousSessionId, null)).toEqual(
          gpc ? [topic] : [],
        )
      },
    )

    it('rejects otp as a login field', async () => {
      const response = await createRequest()
        .post('/api/v1/auth/email-address/login')
        .send({ emailAddress: createUniqueTestEmail('otp'), otp: 'ABCDEFGHJK' })
        .expect(422)

      expect(response.body.message).toContain('Invalid request body')
    })

    it('creates a new user on first login', async () => {
      const emailAddress = createUniqueTestEmail('new-user')
      const { token } = await createEmailAddressLoginToken(emailAddress)

      const response = await request
        .post('/api/v1/auth/email-address/login')
        .send({
          emailAddress,
          token,
          dt: deviceToken,
          st: sessionToken,
        })
        .expect(200)

      expect(response.body.user).toBeDefined()
      expect(response.body.uid).toBe(response.body.user.id)
    })

    it('mints UUIDv7 ids during login with untrusted UUIDv4 cookies', async () => {
      const legacyDid = legacyUuidV4()
      const legacySid = legacyUuidV4()
      const emailAddress = createUniqueTestEmail(`legacy-login-${legacySid.slice(0, 8)}`)
      const { token } = await createEmailAddressLoginToken(emailAddress)
      const dt = await signLegacyDeviceJwt({ did: legacyDid })
      const st = await signLegacySessionJwt({ did: legacyDid, sid: legacySid, uid: null })

      const response = await request
        .post('/api/v1/auth/email-address/login')
        .send({
          emailAddress,
          token,
          dt,
          st,
        })
        .expect(200)

      expect(response.body.user).toBeDefined()
      expect(isUUIDv7(response.body.did)).toBe(true)
      expect(isUUIDv7(response.body.sid)).toBe(true)
      expect(isUUIDv7(response.body.session.did)).toBe(true)
      expect(isUUIDv7(response.body.session.sid)).toBe(true)
      expect(response.body.did).not.toBe(legacyDid)
      expect(response.body.sid).not.toBe(legacySid)
      expect(response.body.session.did).not.toBe(legacyDid)
      expect(response.body.session.sid).not.toBe(legacySid)
    })

    it('validates required fields', async () => {
      const req = createRequest()

      const missingEmail = await req
        .post('/api/v1/auth/email-address/login')
        .send({ token: 'ABC123', dt: deviceToken, st: sessionToken })
        .expect(422)
      expect(missingEmail.body.message).toContain('emailAddress is required')

      const missingToken = await req
        .post('/api/v1/auth/email-address/login')
        .send({ emailAddress: 'tests@voucha.ai', dt: deviceToken, st: sessionToken })
        .expect(422)
      expect(missingToken.body.message).toContain('token is required')
    })

    it('rejects invalid credentials and invalid content type', async () => {
      const req = createRequest()
      const emailAddress = 'tests@voucha.ai'
      const { token } = await createEmailAddressLoginToken(emailAddress)

      const invalidToken = await req
        .post('/api/v1/auth/email-address/login')
        .send({ emailAddress, token: 'INVALID', dt: deviceToken, st: sessionToken })
        .expect(401)
      expect(invalidToken.body.message).toContain('Invalid email address or one-time password')

      const wrongEmail = await req
        .post('/api/v1/auth/email-address/login')
        .send({
          emailAddress: 'tests+different@voucha.ai',
          token,
          dt: deviceToken,
          st: sessionToken,
        })
        .expect(401)
      expect(wrongEmail.body.message).toContain('Invalid email address or one-time password')

      await req.post('/api/v1/auth/email-address/login').send('not json').expect(415)
    })

    it('rejects a literal JSON null body', async () => {
      const response = await createRequest()
        .post('/api/v1/auth/email-address/login')
        .set('Content-Type', 'application/json')
        .send('null')
        .expect(422)

      expect(response.body.message).toBe('Invalid request body')
    })

    it('returns 400 for malformed JSON and exercises the rate-limit-before-rethrow path', async () => {
      const response = await createRequest()
        .post('/api/v1/auth/email-address/login')
        .set('Content-Type', 'application/json')
        .send('{not valid json')
        .expect(400)

      expect(response.body.message).toBe('Invalid JSON')
    })

    it('returns 401 when honeypot field is filled', async () => {
      const req = createRequest()
      const emailAddress = createUniqueTestEmail('hp-login')
      const { token } = await createEmailAddressLoginToken(emailAddress)

      await req
        .post('/api/v1/auth/email-address/login')
        .send({
          emailAddress,
          token,
          hp_phone: '555-1234',
          dt: deviceToken,
          st: sessionToken,
        })
        .expect(401)
    })

    it('rate limits repeated verification attempts', async () => {
      // The login-verify limiter (emailLoginVerifyRateLimiter) uses a real 60s sliding window
      // (Valkey ZADD/ZCOUNT). Driving it with 9 sequential HTTP round-trips races that window:
      // on a loaded shard the round-trips can take >60s, letting the earliest increments age out
      // before the 10th request, which flakily returns 401 instead of 429. Call the public service
      // boundary 9 times to seed the same counter quickly, then use one real request to trip it.
      const req = createRequest()
      const sharedIp = nextTestRequestIp()
      const emailAddress = createUniqueTestEmail('rate-limit')

      for (let seed = 0; seed < 9; seed += 1) {
        await assertEmailTokenVerificationAllowed({
          emailAddress: sanitizeEmailAddress(emailAddress),
        })
      }

      const tokens = await createDeviceAndSessionTokens({ did: v7(), sid: v7() })
      const limited = await req
        .post('/api/v1/auth/email-address/login')
        .set('x-forwarded-for', sharedIp)
        .send({
          emailAddress,
          token: 'BADTOKEN',
          dt: tokens.deviceToken.token,
          st: tokens.sessionToken.token,
        })
        .expect(429)

      expect(limited.body.message).toContain('Too many requests')
    })
  })
})
