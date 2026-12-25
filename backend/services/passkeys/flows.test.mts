import { describe, expect, it } from 'vitest'
import { createTestUser, insertTestPasskey } from '@voucha/test-helpers'
import { rejectPostgresWriteForTest } from '@voucha/test-helpers/injected-failures'
import {
  getPasskeyAuthenticationOptions,
  verifyPasskeyAuthentication,
} from './authentication-flows.mts'
import { consumeAuthenticationChallenge } from '@services/authentication-challenges'
import { randomUUID } from 'node:crypto'
import { getPasskeyRegistrationOptions, verifyPasskeyRegistration } from './flows.mts'
import { getRpId } from './config.mts'
import { createTestPasskeyAuthenticator } from '@voucha/test-helpers/entities/passkey-authentication'

const origin = 'https://localhost:8787'
const verifyRegistration = (name = 'My Passkey', userId = 'user-id', deviceId = 'device-id') =>
  verifyPasskeyRegistration(userId, deviceId, origin, {}, name)
const verifyAuthentication = (userId: string, response: unknown) =>
  verifyPasskeyAuthentication(userId, 'device-id', origin, response)

describe('passkey flows', () => {
  describe('registration', () => {
    it('rejects an expired challenge', async () => {
      await expect(verifyRegistration()).rejects.toMatchObject({
        status: 400,
        message: 'Registration challenge expired or not found',
      })
    })

    it.each(['   ', 'x'.repeat(101)])('rejects invalid name %#', async name => {
      await expect(verifyRegistration(name)).rejects.toMatchObject({ status: 422 })
    })

    it('preserves deployed policy and state key', async () => {
      const user = await createTestUser()
      const deviceId = `registration-key-${Date.now()}`
      const options = await getPasskeyRegistrationOptions(user, deviceId, origin)

      expect(options).toMatchObject({
        rp: { id: 'localhost', name: 'Vouchington' },
        timeout: 60_000,
        attestation: 'none',
        authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' },
      })
      expect(options.pubKeyCredParams.map(({ alg }) => alg)).toEqual([-8, -7, -257])
      expect(Buffer.from(options.user.id, 'base64url')).toEqual(Buffer.from(user.id))
      await expect(
        consumeAuthenticationChallenge(`passkey-reg:${user.id}:${deviceId}`),
      ).resolves.toBe(options.challenge)
    })

    it.each([
      ['https://staging.voucha.ai', 'staging.voucha.ai'],
      ['https://staging.voucha.ai:8443', 'staging.voucha.ai'],
      ['http://localhost:3000', 'localhost'],
    ])('issues options for %s with RP ID %s', async (requestOrigin, rpId) => {
      expect(getRpId(requestOrigin)).toBe(rpId)
      const user = await createTestUser()
      const options = await getPasskeyRegistrationOptions(user, `rp-${randomUUID()}`, requestOrigin)
      expect(options.rp.id).toBe(rpId)
    })

    it('rejects an unparseable origin', () => {
      expect(() => getRpId('http://')).toThrow(expect.objectContaining({ status: 400 }))
    })

    it('maps a failed verification after consuming its real challenge', async () => {
      const user = await createTestUser()
      const deviceId = `registration-failure-${Date.now()}-${Math.random().toString(36).slice(2)}`
      await getPasskeyRegistrationOptions(user, deviceId, origin)
      await expect(verifyRegistration('My Passkey', user.id, deviceId)).rejects.toMatchObject({
        status: 400,
        message: 'Registration verification failed',
      })
    })
  })

  describe('authentication', () => {
    it('preserves the deployed state key', async () => {
      const user = await createTestUser()
      const suffix = `authentication-key-${Date.now()}-${Math.random().toString(36).slice(2)}`
      await insertTestPasskey(user.id, suffix)
      const deviceId = `authentication-device-${suffix}`
      const options = await getPasskeyAuthenticationOptions(user.id, deviceId, origin)

      await expect(
        consumeAuthenticationChallenge(`passkey-auth:${user.id}:${deviceId}`),
      ).resolves.toBe(options.challenge)
    })

    it('maps a missing credential list and an expired challenge', async () => {
      await expect(
        getPasskeyAuthenticationOptions(randomUUID(), 'device-id', origin),
      ).rejects.toMatchObject({ status: 400, message: 'No passkeys registered for this user' })
      await expect(verifyAuthentication(randomUUID(), {})).rejects.toMatchObject({
        status: 400,
        message: 'Authentication challenge expired or not found',
      })
    })

    it('verifies an assertion signed for the request host and rejects another RP ID', async () => {
      const user = await createTestUser()
      const stagingOrigin = 'https://staging.rp-test.example'
      const authenticator = await createTestPasskeyAuthenticator(
        user.id,
        'staging.rp-test.example',
        stagingOrigin,
      )
      const deviceId = `authentication-rp-${randomUUID()}`
      const options = await getPasskeyAuthenticationOptions(user.id, deviceId, stagingOrigin)
      expect(options.rpId).toBe('staging.rp-test.example')
      await expect(
        verifyPasskeyAuthentication(
          user.id,
          deviceId,
          stagingOrigin,
          authenticator.createAssertion(options.challenge),
        ),
      ).resolves.toEqual({ verified: true, passkeyId: authenticator.passkeyId })

      const wrongDevice = `authentication-rp-wrong-${randomUUID()}`
      const wrongOptions = await getPasskeyAuthenticationOptions(user.id, wrongDevice, origin)
      expect(wrongOptions.rpId).toBe('localhost')
      await expect(
        verifyPasskeyAuthentication(
          user.id,
          wrongDevice,
          origin,
          authenticator.createAssertion(wrongOptions.challenge, { origin }),
        ),
      ).resolves.toEqual({ verified: false, passkeyId: authenticator.passkeyId })
    })

    it('rejects an assertion from a credential that is not registered', async () => {
      const user = await createTestUser()
      const authenticator = await createTestPasskeyAuthenticator(user.id, 'localhost', origin)
      const deviceId = `authentication-unknown-${randomUUID()}`
      const options = await getPasskeyAuthenticationOptions(user.id, deviceId, origin)
      const unknown = randomUUID()

      await expect(
        verifyPasskeyAuthentication(user.id, deviceId, origin, {
          ...authenticator.createAssertion(options.challenge),
          id: unknown,
          rawId: unknown,
        }),
      ).rejects.toMatchObject({ status: 400, message: 'Passkey not found' })
    })

    it('passes an unexpected error through unchanged', async () => {
      const deviceId = `authentication-outage-${randomUUID()}`
      const failure = new Error('challenge store unavailable')
      const restore = rejectPostgresWriteForTest(
        'consumeAuthenticationChallenge',
        failure,
        values => values.some(value => String(value).endsWith(deviceId)),
      )

      await expect(verifyPasskeyAuthentication(randomUUID(), deviceId, origin, {})).rejects.toBe(
        failure,
      )
      restore()
    })
  })
})
