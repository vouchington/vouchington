import { getValidSessionKey, invalidateSessionValidity } from '@data-stores/valkey/session-validity'
import {
  withRejectedPostgresQueryForTest,
  runAfterPostgresWriteForTest,
  rejectPostgresWriteForTest,
} from '@voucha/test-helpers/injected-failures'
import { it, expect, describe, vi } from 'vitest'
import { sessionValkeyClient } from '@data-stores/valkey/clients'
import {
  DEVICE_EXPIRATION_SECONDS,
  ATTESTED_SESSION_EXPIRATION_SECONDS,
  SESSION_EXPIRATION_SECONDS,
} from '@ts-shared/session-jwt'
import { getJwtRevokedKey } from './constants.mts'
import { revokeSession, isSessionRevoked } from './revocation.mts'
import { revokeSessionKeys, revokeUserSessionsBefore } from './session-revocation-keys.mts'
import { withAbortedPostgresTransactionForTest } from '@voucha/test-helpers/postgres-aborted-transaction'
import { v7 } from 'uuid'
import { createTestUserDirect } from '@voucha/test-helpers/entities/users'
import { createDeviceAndSessionTokens } from './create.mts'
import { withTwoOpenTransactionsForTest } from '@voucha/test-helpers/two-open-transactions'
import { readTestSessionRevokedAt } from '@voucha/test-helpers/session-revoked-at'

describe('revocation', () => {
  it('isSessionRevoked returns false for a session that has not been revoked', async () => {
    const sid = v7()
    const result = await isSessionRevoked(sid)
    expect(result).toBe(false)
  })

  it('revokeSession marks session as revoked', async () => {
    const sid = v7()

    await revokeSession(sid)
    const result = await isSessionRevoked(sid)
    expect(result).toBe(true)
  })

  it('revokeSession is idempotent', async () => {
    const sid = v7()

    await revokeSession(sid)
    await revokeSession(sid)
    expect(await isSessionRevoked(sid)).toBe(true)
  })

  it('keeps the first revocation timestamp when two transactions revoke the same session', async () => {
    const { id: userId } = await createTestUserDirect()
    const tokens = await createDeviceAndSessionTokens({ uid: userId, did: v7() })
    const sid = tokens.sessionToken.payload.sid
    const { afterFirst, afterSecond } = await withTwoOpenTransactionsForTest(
      async (first, second) => {
        await revokeSession(sid, { query: first })
        // Blocks on the first transaction's row lock, then re-checks revoked_at IS NULL.
        const secondRevoke = revokeSession(sid, { query: second })
        await first.commit()
        const firstRevokedAt = await readTestSessionRevokedAt(sid)
        await secondRevoke
        await second.commit()
        const secondRevokedAt = await readTestSessionRevokedAt(sid)
        return { afterFirst: firstRevokedAt, afterSecond: secondRevokedAt }
      },
    )

    expect(afterFirst).toBeInstanceOf(Date)
    expect(afterSecond).toEqual(afterFirst)
  })

  it('reports a failed durable write while still setting the revocation marker', async () => {
    const sid = v7()

    await expect(
      withRejectedPostgresQueryForTest(
        statement => statement.includes('/* updateSessionRevocationRegistry */'),
        'database unavailable',
        query => revokeSession(sid, { query }),
      ),
    ).rejects.toThrow('database unavailable')

    await expect(isSessionRevoked(sid)).resolves.toBe(true)
  })

  it('propagates the PostgreSQL failure for a strict registry write in an aborted transaction', async () => {
    const sid = v7()

    await expect(
      withAbortedPostgresTransactionForTest(options => revokeSession(sid, options)),
    ).rejects.toMatchObject({ code: '25P02' })
    await expect(isSessionRevoked(sid)).resolves.toBe(true)
  })

  it('revoking one session does not affect another session', async () => {
    const sid1 = v7()
    const sid2 = v7()

    await revokeSession(sid1)
    expect(await isSessionRevoked(sid1)).toBe(true)
    expect(await isSessionRevoked(sid2)).toBe(false)
  })

  it('publishes revocation for a one-session batch', async () => {
    const sid = v7()

    await revokeSessionKeys([sid])

    await expect(isSessionRevoked(sid)).resolves.toBe(true)
  })

  it('fails closed instead of treating a null batch result as not revoked', async () => {
    const userId = v7()
    const sid = v7()

    const exec = vi.spyOn(sessionValkeyClient, 'exec').mockResolvedValueOnce(null)

    await expect(
      isSessionRevoked(sid, { userId, issuedAt: Math.floor(Date.now() / 1000) }),
    ).rejects.toThrow('isSessionRevoked: valkey batch exec returned no result')

    exec.mockRestore()
  })

  it('does not revoke replacement logins issued in the cutoff second', async () => {
    const { id: userId } = await createTestUserDirect()
    const tokens = await createDeviceAndSessionTokens({ uid: userId, did: v7() })
    const sid = tokens.sessionToken.payload.sid
    const cutoffSeconds = Math.floor(Date.now() / 1000)

    await revokeUserSessionsBefore(userId, cutoffSeconds)

    await expect(isSessionRevoked(sid, { userId, issuedAt: cutoffSeconds - 1 })).resolves.toBe(true)
    await expect(isSessionRevoked(sid, { userId, issuedAt: cutoffSeconds })).resolves.toBe(true)
    await expect(isSessionRevoked(sid, { userId, issuedAt: cutoffSeconds + 1 })).resolves.toBe(
      false,
    )
  })

  it('honors a direct session revocation while checking the user cutoff', async () => {
    const userId = v7()
    const sid = v7()
    const cutoffSeconds = Math.floor(Date.now() / 1000)

    await revokeSession(sid)
    await revokeUserSessionsBefore(userId, cutoffSeconds - 10)

    await expect(isSessionRevoked(sid, { userId, issuedAt: cutoffSeconds })).resolves.toBe(true)
  })

  it('keeps revocation flags for the longest supported session lifetime', async () => {
    const sid = v7()
    const expectedTtlSeconds = Math.max(
      SESSION_EXPIRATION_SECONDS,
      ATTESTED_SESSION_EXPIRATION_SECONDS,
    )

    await revokeSession(sid)

    const ttlSeconds = await sessionValkeyClient.ttl(getJwtRevokedKey(sid))
    expect(ttlSeconds).toBeGreaterThan(SESSION_EXPIRATION_SECONDS)
    expect(ttlSeconds).toBeLessThanOrEqual(expectedTtlSeconds)
    expect(ttlSeconds).toBeGreaterThan(expectedTtlSeconds - 60)
  })
})

async function pairedSession() {
  const { id: userId } = await createTestUserDirect()
  const deviceId = v7()
  const tokens = await createDeviceAndSessionTokens({ uid: userId, did: deviceId })
  const { sid } = tokens.sessionToken.payload
  return {
    sid,
    options: { userId, deviceId, issuedAt: Math.floor(Date.now() / 1000), mfaVerifiedAt: null },
  }
}

describe('session validity', () => {
  it('binds the short-lived result to the user, device and exact MFA proof', async () => {
    const { sid, options } = await pairedSession()
    expect(await isSessionRevoked(sid, options)).toBe(false)
    const ttl = await sessionValkeyClient.pttl(getValidSessionKey(sid))
    expect(ttl).toBeGreaterThan(0)
    expect(ttl).toBeLessThanOrEqual(30_000)
    expect(await isSessionRevoked(sid, { ...options, userId: v7() })).toBe(true)
    expect(await isSessionRevoked(sid, { ...options, deviceId: v7() })).toBe(true)
    expect(await isSessionRevoked(sid, { ...options, mfaVerifiedAt: options.issuedAt })).toBe(true)
  })

  it('caps the positive TTL at the durable device expiry', async () => {
    const { id: userId } = await createTestUserDirect()
    const deviceId = v7()
    const issuedAt = Math.floor(Date.now() / 1000) - DEVICE_EXPIRATION_SECONDS + 15
    const tokens = await createDeviceAndSessionTokens({
      uid: userId,
      did: deviceId,
      clock: () => issuedAt * 1000,
    })
    const { sid } = tokens.sessionToken.payload
    expect(await isSessionRevoked(sid, { userId, deviceId, issuedAt, mfaVerifiedAt: null })).toBe(
      false,
    )
    const ttl = await sessionValkeyClient.pttl(getValidSessionKey(sid))
    expect(ttl).toBeGreaterThan(0)
    expect(ttl).toBeLessThanOrEqual(15_000)
  })

  it('honors a new user cutoff even on a validity hit', async () => {
    const { sid, options } = await pairedSession()
    expect(await isSessionRevoked(sid, options)).toBe(false)
    await revokeUserSessionsBefore(options.userId, options.issuedAt)
    expect(await isSessionRevoked(sid, options)).toBe(true)
  })

  it('does not repopulate validity when a device change races a primary read', async () => {
    const { sid, options } = await pairedSession()
    const restore = runAfterPostgresWriteForTest(async statement => {
      if (statement.includes('isDurablyRevoked')) await invalidateSessionValidity([sid])
    })
    try {
      await isSessionRevoked(sid, options)
      expect(await sessionValkeyClient.get(getValidSessionKey(sid))).toBeNull()
    } finally {
      restore()
    }
  })

  it('does not authorize a registry-active session when its logout marker is unreadable', async () => {
    const { sid, options } = await pairedSession()
    await expect(
      withRejectedPostgresQueryForTest(
        statement => statement.includes('/* updateSessionRevocationRegistry */'),
        'database unavailable',
        query => revokeSession(sid, { query }),
      ),
    ).rejects.toThrow('database unavailable')
    expect(await isSessionRevoked(sid, options)).toBe(true)
    using exec = vi.spyOn(sessionValkeyClient, 'exec')
    exec.mockRejectedValueOnce(new Error('unreadable logout marker'))
    await expect(isSessionRevoked(sid, options)).rejects.toThrow('unreadable logout marker')
  })

  it('falls back to the registry on Valkey failure and propagates a failed primary check', async () => {
    const { sid, options } = await pairedSession()
    await revokeSession(sid)
    const exec = vi
      .spyOn(sessionValkeyClient, 'exec')
      .mockRejectedValue(new Error('session store unavailable'))
    try {
      expect(await isSessionRevoked(sid, options)).toBe(true)
      const restore = rejectPostgresWriteForTest(
        'isDurablyRevoked',
        new Error('primary unavailable'),
      )
      try {
        await expect(isSessionRevoked(sid, options)).rejects.toThrow('primary unavailable')
      } finally {
        restore()
      }
    } finally {
      exec.mockRestore()
    }
  })
})
