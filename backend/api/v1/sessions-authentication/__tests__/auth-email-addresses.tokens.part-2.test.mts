import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { emails } from '@queues/emails/queues'
import { holdQueueAdmission } from '@voucha/test-helpers/queue-admission-hold'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

import { createRequest, nextTestRequestIp, request } from '@voucha/test-helpers/api/server'
import { TEST_CAPTCHA_TOKEN } from '@voucha/test-helpers/captcha/test-captcha-token'
import { installEmailDomainDnsMock } from '@voucha/test-helpers/email-domain-dns'
import {
  createUniqueTestEmail,
  createAppAttestAssertionHeaders,
  getLatestEmailAddressLoginTokenHash,
  readEnqueuedJob,
  useAppAttestBypassConfig,
} from '@voucha/test-helpers'

import { createDeviceAndSessionTokens } from '@services/jwt-session'
import { routeRateLimitConfig } from '@services/route-rate-limits/config'
import { v7 } from 'uuid'

describe('Email Address Authentication Routes', () => {
  installEmailDomainDnsMock()

  let originalRouteRateLimitConfig: ReturnType<typeof routeRateLimitConfig.getFields>

  beforeEach(async () => {
    vi.clearAllMocks()
    originalRouteRateLimitConfig = routeRateLimitConfig.getFields()
    overrideDynamicConfigFieldsForTest(routeRateLimitConfig, { enabled: false })

    const did = v7()
    const sid = v7()
    await createDeviceAndSessionTokens({ did, sid })
  })

  afterEach(async () => {
    overrideDynamicConfigFieldsForTest(routeRateLimitConfig, originalRouteRateLimitConfig)
  })

  describe('POST /api/v1/auth/email-address/tokens', () => {
    it('does not rate limit distinct credentials', async () => {
      const email1 = createUniqueTestEmail('different-1')
      const email2 = createUniqueTestEmail('different-2')

      // Use fresh tokens for both requests to avoid rate limit contamination from other tests
      const firstTokens = await createDeviceAndSessionTokens({ did: v7(), sid: v7() })
      const secondTokens = await createDeviceAndSessionTokens({ did: v7(), sid: v7() })

      await request
        .post('/api/v1/auth/email-address/tokens')
        .set('x-forwarded-for', nextTestRequestIp())
        .send({
          emailAddress: email1,
          cf_turnstile_response: TEST_CAPTCHA_TOKEN,
          dt: firstTokens.deviceToken.token,
          st: firstTokens.sessionToken.token,
        })
        .expect(200)

      await request
        .post('/api/v1/auth/email-address/tokens')
        .set('x-forwarded-for', nextTestRequestIp())
        .send({
          emailAddress: email2,
          cf_turnstile_response: TEST_CAPTCHA_TOKEN,
          dt: secondTokens.deviceToken.token,
          st: secondTokens.sessionToken.token,
        })
        .expect(200)
    })

    it('rejects uiLocale as a token request field', async () => {
      const response = await createRequest()
        .post('/api/v1/auth/email-address/tokens')
        .send({ emailAddress: createUniqueTestEmail('locale-field'), uiLocale: 'en' })
        .expect(422)

      expect(response.body.message).toContain('Invalid request body')
    })

    it('rejects non-string, non-null ui_locale values', async () => {
      const response = await createRequest()
        .post('/api/v1/auth/email-address/tokens')
        .send({
          emailAddress: createUniqueTestEmail('locale-shape'),
          ui_locale: {},
        })
        .expect(422)

      expect(response.body.message).toContain('Invalid request body')
    })

    it('accepts a null ui_locale after committing the token and admitting email', async () => {
      const emailAddress = createUniqueTestEmail('locale-null')
      const tokens = await createDeviceAndSessionTokens({ did: v7(), sid: v7() })
      const gate = holdQueueAdmission(
        emails,
        'processSendEmailAddressLoginToken',
        data =>
          typeof data === 'object' &&
          data !== null &&
          'input' in data &&
          typeof data.input === 'object' &&
          data.input !== null &&
          'emailAddress' in data.input &&
          data.input.emailAddress === emailAddress,
      )
      let entered = false
      let settled = false
      const responsePromise = Promise.resolve(
        createRequest()
          .post('/api/v1/auth/email-address/tokens')
          .send({
            emailAddress,
            ui_locale: null,
            dt: tokens.deviceToken.token,
            st: tokens.sessionToken.token,
          })
          .expect(200),
      ).then(response => {
        settled = true
        return response
      })
      void responsePromise.catch(() => undefined)

      try {
        await gate.entered
        entered = true
        expect(await getLatestEmailAddressLoginTokenHash(emailAddress)).not.toBeNull()
        expect(settled).toBe(false)
        gate.release()
        const response = await responsePromise
        expect(response.body.email_address).toBe(emailAddress)
        const job = await readEnqueuedJob(emails, await gate.admitted)
        expect(job.data).toMatchObject({
          input: { emailAddress, uiLocale: null },
          variables: { token: expect.any(String) },
        })
      } finally {
        gate.release()
        await responsePromise.catch(() => undefined)
        if (entered) {
          const admitted = await gate.admitted.catch(() => null)
          await admitted?.remove()
        }
        gate.restore()
      }
    })

    describe('App Attest bypass', () => {
      useAppAttestBypassConfig()

      it('creates a login token via a valid App Attest assertion without any Turnstile token', async () => {
        const req = createRequest()
        const emailAddress = createUniqueTestEmail('app-attest')
        // This route has no prior authenticateAs() call, so `ctx.getDeviceTokenData()` (called
        // internally by verifyCaptchaOrAttestation) would otherwise mint a fresh random `did` --
        // an explicit `dt` cookie is required so the request's `did` matches the one the
        // attestation key below is bound to.
        const did = v7()
        const { deviceToken } = await createDeviceAndSessionTokens({ did })
        const headers = await createAppAttestAssertionHeaders({
          did,
          actionTag: 'auth.email-address-tokens',
        })

        const response = await req
          .post('/api/v1/auth/email-address/tokens')
          .set('Cookie', `dt=${deviceToken.token}`)
          .set('x-app-attest-key-id', headers['x-app-attest-key-id'])
          .set('x-app-attest-assertion', headers['x-app-attest-assertion'])
          .set('x-app-attest-challenge-id', headers['x-app-attest-challenge-id'])
          .send({ emailAddress })
          .expect(200)

        expect(response.body.email_address).toContain('app-attest')
      })
    })
  })
})
