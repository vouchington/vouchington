import { describe, it, expect, beforeAll } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { installEmailDomainDnsMock } from '@voucha/test-helpers/email-domain-dns'
import {
  createTestUser,
  generateTestTotpCode,
  insertTestPasskey,
  insertTestTotpAuthenticator,
} from '@voucha/test-helpers'
import { createLoginAttempt, countMfaLoginAttempt } from '@services/mfa/login-attempt'
import { countTotpReAuthAttempt } from '@services/mfa/re-auth-failures'
import type { PrivateUser } from '@services/users/types'
import { v7 } from 'uuid'
import { randomUUID } from 'node:crypto'
import { createTestPasskeyAuthenticator } from '@voucha/test-helpers/entities/passkey-authentication'
import { backendResponseContracts } from '../../../../test-helpers/api-fixtures/response-contracts.mts'
import { validateResponseContract } from '../../../../test-helpers/api-fixtures/contract-schema.mts'

const origin = 'https://localhost:8787'
const verificationRoute = '/api/v1/auth/mfa/passkeys/authentication/verification'

async function startPasskeyStep(user: PrivateUser) {
  const attemptId = await createLoginAttempt({
    userId: user.id,
    firstFactor: { type: 'email', emailAddress: user.email_address! },
    deviceId: v7(),
    sessionId: v7(),
  })
  const res = await createRequest()
    .post('/api/v1/auth/mfa/passkeys/authentication/options')
    .send({ login_attempt_id: attemptId })
    .expect(200)
  return { attemptId, challenge: res.body.options.challenge as string }
}

describe('MFA API Routes', () => {
  installEmailDomainDnsMock()

  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
  })

  describe('POST /api/v1/auth/mfa/passkeys/authentication/options', () => {
    it('returns 415 without JSON content-type', async () => {
      const req = createRequest()
      await req
        .post('/api/v1/auth/mfa/passkeys/authentication/options')
        .set('Content-Type', 'text/plain')
        .send('not json')
        .expect(415)
    })

    it('returns 422 without login_attempt_id', async () => {
      const req = createRequest()
      const res = await req
        .post('/api/v1/auth/mfa/passkeys/authentication/options')
        .send({})
        .expect(422)

      expect(res.body.message).toContain('login_attempt_id is required')
    })

    it('returns 401 for invalid login attempt', async () => {
      const req = createRequest()
      await req
        .post('/api/v1/auth/mfa/passkeys/authentication/options')
        .send({ login_attempt_id: 'nonexistent-id' })
        .expect(401)
    })

    it('returns passkey authentication options for a valid attempt', async () => {
      const passkeyUser = await createTestUser()
      const suffix = `mfa-pk-opts-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      await insertTestPasskey(passkeyUser.id, suffix)

      const attemptId = await createLoginAttempt({
        userId: passkeyUser.id,
        firstFactor: { type: 'email', emailAddress: passkeyUser.email_address! },
        deviceId: v7(),
        sessionId: v7(),
      })

      const req = createRequest()
      const res = await req
        .post('/api/v1/auth/mfa/passkeys/authentication/options')
        .send({ login_attempt_id: attemptId })
        .expect(200)

      expect(res.body.options).toBeDefined()
      expect(res.body.options.challenge).toBeDefined()
    })
  })

  describe('POST /api/v1/auth/mfa/passkeys/authentication/verification', () => {
    it('returns 415 without JSON content-type', async () => {
      const req = createRequest()
      await req
        .post('/api/v1/auth/mfa/passkeys/authentication/verification')
        .set('Content-Type', 'text/plain')
        .send('not json')
        .expect(415)
    })

    it('returns 422 without login_attempt_id', async () => {
      const req = createRequest()
      const res = await req
        .post('/api/v1/auth/mfa/passkeys/authentication/verification')
        .send({ response: {} })
        .expect(422)

      expect(res.body.message).toContain('login_attempt_id is required')
    })

    it('returns 422 without response', async () => {
      const req = createRequest()
      const res = await req
        .post('/api/v1/auth/mfa/passkeys/authentication/verification')
        .send({ login_attempt_id: v7() })
        .expect(422)

      expect(res.body.message).toContain('response is required')
    })

    it('returns 401 for invalid login attempt', async () => {
      const req = createRequest()
      await req
        .post('/api/v1/auth/mfa/passkeys/authentication/verification')
        .send({ login_attempt_id: 'nonexistent-id', response: {} })
        .expect(401)
    })

    it('answers an unknown, foreign, or failing passkey identically', async () => {
      const owner = await createTestUser()
      const own = await createTestPasskeyAuthenticator(owner.id, 'localhost', origin)
      const otherUser = await createTestUser()
      const foreign = await createTestPasskeyAuthenticator(otherUser.id, 'localhost', origin)
      const unknownId = randomUUID()

      const failures = [
        (challenge: string) => ({
          ...own.createAssertion(challenge),
          id: unknownId,
          rawId: unknownId,
        }),
        (challenge: string) => foreign.createAssertion(challenge),
        (challenge: string) => own.createAssertion(challenge, { origin: 'https://other.example' }),
      ]
      const answers = []
      for (const assertion of failures) {
        const { attemptId, challenge } = await startPasskeyStep(owner)
        const res = await createRequest()
          .post(verificationRoute)
          .send({ login_attempt_id: attemptId, response: assertion(challenge) })
          .expect(401)
        answers.push({ body: res.body, headers: Object.keys(res.headers).toSorted() })
      }

      expect(answers[0]!.body).toMatchObject({
        message: 'Passkey verification failed',
        code: 'PASSKEY_VERIFICATION_FAILED',
      })
      expect(answers[1]).toEqual(answers[0])
      expect(answers[2]).toEqual(answers[0])
    })

    it('keeps separate errors for a malformed response and a used challenge', async () => {
      const owner = await createTestUser()
      await createTestPasskeyAuthenticator(owner.id, 'localhost', origin)
      const { attemptId } = await startPasskeyStep(owner)
      const send = () =>
        createRequest()
          .post(verificationRoute)
          .send({ login_attempt_id: attemptId, response: {} })
          .expect(400)

      expect((await send()).body.message).toBe('Invalid authentication response')
      expect((await send()).body.message).toBe('Authentication challenge expired or not found')
    })

    it('rejects passkey verification after the MFA failure threshold is reached', async () => {
      const attempt = {
        firstFactor: { type: 'email' as const, emailAddress: 'tests+schema@voucha.ai' },
        userId: v7(),
        deviceId: v7(),
        sessionId: v7(),
      }
      const attemptId = await createLoginAttempt(attempt)

      for (const expectedLimited of [false, false, false, false, false, false, true]) {
        await expect(countMfaLoginAttempt(attemptId, attempt)).resolves.toBe(expectedLimited)
      }

      await createRequest()
        .post('/api/v1/auth/mfa/passkeys/authentication/verification')
        .send({ login_attempt_id: attemptId, response: {} })
        .expect(429)
    })
  })

  describe('POST /api/v1/auth/mfa/re-auth/email/verification', () => {
    it('returns 415 without JSON content-type', async () => {
      const req = createRequest()
      await req.authenticateAs(user)

      await req
        .post('/api/v1/auth/mfa/re-auth/email/verification')
        .set('Content-Type', 'text/plain')
        .send('not json')
        .expect(415)
    })

    it('returns 422 without code', async () => {
      const req = createRequest()
      await req.authenticateAs(user)

      const res = await req.post('/api/v1/auth/mfa/re-auth/email/verification').send({}).expect(422)

      expect(res.body.message).toContain('code is required')
    })

    it('returns 401 for invalid code', async () => {
      const req = createRequest()
      await req.authenticateAs(user)

      await req
        .post('/api/v1/auth/mfa/re-auth/email/verification')
        .send({ code: 'INVALID' })
        .expect(401)
    })
  })

  describe('POST /api/v1/auth/mfa/re-auth/totp/verification', () => {
    it('returns 415 without JSON content-type', async () => {
      const req = createRequest()
      await req.authenticateAs(user)

      await req
        .post('/api/v1/auth/mfa/re-auth/totp/verification')
        .set('Content-Type', 'text/plain')
        .send('not json')
        .expect(415)
    })

    it('returns 422 without code', async () => {
      const req = createRequest()
      await req.authenticateAs(user)

      const res = await req.post('/api/v1/auth/mfa/re-auth/totp/verification').send({}).expect(422)

      expect(res.body.message).toContain('code is required')
    })

    it('returns 401 for invalid TOTP code', async () => {
      const totpUser = await createTestUser()
      const suffix = `reauth-totp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      await insertTestTotpAuthenticator(totpUser.id, suffix)

      const req = createRequest()
      await req.authenticateAs(totpUser)

      await req
        .post('/api/v1/auth/mfa/re-auth/totp/verification')
        .send({ code: '000000' })
        .expect(401)
    })

    it('accepts a valid sixth TOTP attempt and clears the scoped budget', async () => {
      const totpUser = await createTestUser()
      const suffix = `reauth-valid-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

      for (let i = 0; i < 5; i++) await countTotpReAuthAttempt(totpUser.id)

      // Use the known test secret so we can generate the valid code
      await insertTestTotpAuthenticator(totpUser.id, suffix)
      const code = generateTestTotpCode()

      const req = createRequest()
      await req.authenticateAs(totpUser)

      const res = await req
        .post('/api/v1/auth/mfa/re-auth/totp/verification')
        .send({ code })
        .expect(200)

      expect(
        validateResponseContract(
          backendResponseContracts['POST:/api/v1/auth/mfa/re-auth/totp/verification']!.schema,
          res.body,
        ),
      ).toEqual([])
      expect(res.body.re_auth_token).toBeTruthy()
      // A successful verified factor clears the user's earlier charged attempts.
      for (let i = 0; i < 6; i++) await countTotpReAuthAttempt(totpUser.id)
      await expect(countTotpReAuthAttempt(totpUser.id)).rejects.toMatchObject({ status: 429 })
    })
  })
})
