import { observeLoginClaims, observeLoginCutoff } from '@voucha/test-helpers/transaction-boundary'
import { verifyDeviceAndSessionTokens } from '@services/jwt-session'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { getActiveTestUserSessions } from '@voucha/test-helpers/entities/user-sessions'
import { deletePasskey } from './delete.mts'
import { v7 } from 'uuid'
import { createTestPasskeyAuthenticator } from '@voucha/test-helpers/entities/passkey-authentication'
import { describe, it, expect } from 'vitest'
import {
  createTestUser,
  getTestPrivateUserById,
  insertTestPasskey,
  suspendTestUser,
  unsuspendTestUser,
} from '@voucha/test-helpers'
import {
  getDiscoverablePasskeyAuthenticationOptions,
  verifyDiscoverablePasskeyAuthentication,
} from './discoverable-flows.mts'
import { consumeAuthenticationChallenge } from '@services/authentication-challenges'

const RP_ID = 'localhost'
const ORIGIN = `https://${RP_ID}`

describe('discoverable passkey flows', () => {
  it('rejects passkey sign-in when logout lands after the cutoff read', async () => {
    const user = await createTestUser()
    const authenticator = await createTestPasskeyAuthenticator(user.id, RP_ID, ORIGIN)
    const deviceId = v7()
    const options = await getDiscoverablePasskeyAuthenticationOptions(deviceId, ORIGIN)
    const cutoff = observeLoginCutoff(user.id, true)
    await expect(
      verifyDiscoverablePasskeyAuthentication({
        deviceId,
        sessionId: v7(),
        expectedOrigin: ORIGIN,
        authOrigin: 'web',
        response: authenticator.createAssertion(options.challenge, { userVerified: true }),
        deviceContext: { user_agent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0 Safari/537.36' },
        fetchUser: (uid, query) => getTestPrivateUserById(uid, { query }),
      }),
    ).rejects.toMatchObject({ code: 'SESSION_RELOGIN_REQUIRED' })
    expect(cutoff).toEqual([false])
  })

  it('returns options with userVerification required and empty allowCredentials', async () => {
    const deviceId = `disc-opts-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const options = await getDiscoverablePasskeyAuthenticationOptions(deviceId, ORIGIN)

    expect(options.userVerification).toBe('required')
    expect(options.allowCredentials).toHaveLength(0)
    await expect(
      consumeAuthenticationChallenge(`passkey-discoverable-auth:${deviceId}`),
    ).resolves.toBe(options.challenge)
  })

  it('throws 400 when challenge has not been requested', async () => {
    const suffix = `disc-no-challenge-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    await expect(
      verifyDiscoverable(`no-challenge-device-${suffix}`, { id: 'fake' }),
    ).rejects.toMatchObject({
      status: 400,
      message: 'Authentication challenge expired or not found',
    })
  })

  it('throws 400 for response missing id field', async () => {
    const suffix = `disc-no-id-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const deviceId = `no-id-device-${suffix}`
    await getDiscoverablePasskeyAuthenticationOptions(deviceId, ORIGIN)

    await expect(verifyDiscoverable(deviceId, {})).rejects.toMatchObject({
      status: 400,
      message: 'Invalid authentication response',
    })
  })

  it('throws 401 for unknown credential (sign-in not sign-up guard)', async () => {
    const suffix = `disc-unknown-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const deviceId = `unknown-device-${suffix}`
    await getDiscoverablePasskeyAuthenticationOptions(deviceId, ORIGIN)

    await expect(
      verifyDiscoverable(deviceId, { id: `nonexistent-cred-${suffix}` }),
    ).rejects.toMatchObject({ status: 401, message: 'Passkey sign-in failed' })
  })

  it('throws 429 after 6 consecutive unknown-credential failures from the same device', async () => {
    const suffix = `disc-ratelimit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const deviceId = `ratelimit-device-${suffix}`
    for (let i = 0; i < 6; i++) {
      await getDiscoverablePasskeyAuthenticationOptions(deviceId, ORIGIN)
      await expect(
        verifyDiscoverable(deviceId, { id: `nonexistent-${suffix}-${i}` }),
      ).rejects.toMatchObject({ status: 401 })
    }
    await getDiscoverablePasskeyAuthenticationOptions(deviceId, ORIGIN)
    await expect(
      verifyDiscoverable(deviceId, { id: `nonexistent-${suffix}-7` }),
    ).rejects.toMatchObject({ status: 429 })
  })

  it('rejects empty deviceId while creating options', async () => {
    await expect(getDiscoverablePasskeyAuthenticationOptions('', ORIGIN)).rejects.toMatchObject({
      status: 400,
      message: 'Device ID is required',
    })
  })

  it('rejects empty deviceId while verifying', async () => {
    await expect(verifyDiscoverable('', { id: 'fake' })).rejects.toMatchObject({
      status: 400,
      message: 'Device ID is required',
    })
  })

  it('throws 400 for empty sessionId', async () => {
    const suffix = `sid-guard-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    await expect(
      verifyDiscoverable(`guard-device-${suffix}`, { id: 'fake' }, ''),
    ).rejects.toMatchObject({ status: 400, message: 'Session ID is required' })
  })

  it.each(['missing', 'different'] as const)(
    'rejects a %s loaded principal after actual UV verification',
    async loaded => {
      const user = await createTestUser()
      const other = loaded === 'different' ? await createTestUser() : null
      const authenticator = await createTestPasskeyAuthenticator(user.id, RP_ID, ORIGIN)
      const deviceId = v7()
      const options = await getDiscoverablePasskeyAuthenticationOptions(deviceId, ORIGIN)
      await expect(
        verifyDiscoverablePasskeyAuthentication({
          deviceId,
          sessionId: v7(),
          expectedOrigin: ORIGIN,
          authOrigin: 'web',
          response: authenticator.createAssertion(options.challenge, { userVerified: true }),
          fetchUser: async () => other,
        }),
      ).rejects.toMatchObject({ status: 401, message: 'Passkey sign-in failed' })
    },
  )

  it.each([false, true])(
    'mints only after real UV verification (suspended=%s)',
    async suspended => {
      const user = await createTestUser()
      if (suspended) await suspendTestUser(user.id)
      const authenticator = await createTestPasskeyAuthenticator(user.id, RP_ID, ORIGIN)
      const deviceId = v7()
      const options = await getDiscoverablePasskeyAuthenticationOptions(deviceId, ORIGIN)
      const claims = observeLoginClaims(user.id)
      const cutoff = observeLoginCutoff(user.id)
      const result = await verifyDiscoverablePasskeyAuthentication({
        deviceId,
        sessionId: v7(),
        expectedOrigin: ORIGIN,
        authOrigin: 'web',
        response: authenticator.createAssertion(options.challenge, { userVerified: true }),
        deviceContext: { user_agent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0 Safari/537.36' },
        fetchUser: (userId, query) => getTestPrivateUserById(userId, { query }),
      })
      expect(claims).toEqual([false])
      expect(cutoff).toEqual([false])
      expect(result.userId).toBe(user.id)
      expect(result.sessionToken.payload.uid).toBe(user.id)
      expect(Number.isSafeInteger(result.sessionToken.payload.mfa_at)).toBe(true)
      expect(result.sessionToken.payload.mfa_at).toBeGreaterThan(0)
      expect(
        await verifyDeviceAndSessionTokens({
          deviceToken: result.deviceToken.token,
          sessionToken: result.sessionToken.token,
        }),
      ).toMatchObject({ mfa_at: result.sessionToken.payload.mfa_at })
      if (suspended) await unsuspendTestUser(user.id)
    },
  )

  it('does not mint after its verified credential is removed before session admission', async () => {
    const user = await createTestUser()
    const authenticator = await createTestPasskeyAuthenticator(user.id, RP_ID, ORIGIN)
    const deviceId = v7()
    const options = await getDiscoverablePasskeyAuthenticationOptions(deviceId, ORIGIN)
    await expect(
      observeTestPostgresQueryPools(
        'updatePasskeyCounter',
        () =>
          verifyDiscoverablePasskeyAuthentication({
            deviceId,
            sessionId: v7(),
            expectedOrigin: ORIGIN,
            authOrigin: 'web',
            response: authenticator.createAssertion(options.challenge, { userVerified: true }),
            deviceContext: {
              user_agent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0 Safari/537.36',
            },
            fetchUser: (userId, query) => getTestPrivateUserById(userId, { query }),
          }),
        () => deletePasskey(user.id, authenticator.passkeyId),
      ),
    ).rejects.toMatchObject({ status: 401 })
    await expect(getActiveTestUserSessions(user.id)).resolves.toHaveLength(0)
  })

  it('returns 401 when verifyAuthenticationResponse throws (malformed assertion)', async () => {
    const user = await createTestUser()
    const suffix = `disc-malformed-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    await insertTestPasskey(user.id, suffix)
    const deviceId = `malformed-device-${suffix}`
    await getDiscoverablePasskeyAuthenticationOptions(deviceId, ORIGIN)

    await expect(verifyDiscoverable(deviceId, { id: `cred-${suffix}` })).rejects.toMatchObject({
      status: 401,
      message: 'Passkey sign-in failed',
    })
  })
})

function verifyDiscoverable(deviceId: string, response: unknown, sessionId = `sid-${deviceId}`) {
  return verifyDiscoverablePasskeyAuthentication({
    fetchUser: async () => null,
    deviceId,
    sessionId,
    expectedOrigin: ORIGIN,
    authOrigin: 'web',
    response,
  })
}
