import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { Batch, TimeUnit } from '@valkey/valkey-glide'
import { sessionValkeyClient } from '@data-stores/valkey/clients'
import onError from '@modules/on-error'
import { getValidSessionKey } from '@data-stores/valkey/session-validity'
import {
  cacheValidSessionScript,
  getJwtRevokedKey,
  getJwtUserRevokedBeforeKey,
} from './constants.mts'

export { revokeSession } from './user-session-revocation.mts'

/** Returns true if the session has been revoked. */
export async function isSessionRevoked(
  sid: string,
  options?: {
    userId?: string | null
    deviceId?: string
    issuedAt?: number
    mfaVerifiedAt?: number | null
  },
): Promise<boolean> {
  const sessionRevokedKey = getJwtRevokedKey(sid)
  if (options?.userId && options.issuedAt !== undefined) {
    const { userId, deviceId, mfaVerifiedAt, issuedAt } = options
    const key = getValidSessionKey(sid)
    // Only full paired credentials can populate or reuse a positive result.
    const binding =
      deviceId && mfaVerifiedAt !== undefined
        ? JSON.stringify([userId, deviceId, mfaVerifiedAt])
        : null
    const batch = new Batch(false).get(sessionRevokedKey).get(getJwtUserRevokedBeforeKey(userId))
    if (binding) batch.get(key)
    let result
    try {
      result = await sessionValkeyClient.exec(batch, true)
    } catch (err) {
      // A failed registry write can leave logout recorded only in Valkey.
      // PostgreSQL can still prove revocation, but cannot clear an unread marker.
      if (await isDurablyRevoked(sid, userId, deviceId, mfaVerifiedAt)) return true
      throw err
    }
    if (!result || result.length !== (binding ? 3 : 2))
      throw new Error('isSessionRevoked: valkey batch exec returned no result')
    const [revoked, cutoff, cached] = result
    if (revoked !== null) return true
    if (cutoff !== null && (!Number.isFinite(Number(cutoff)) || issuedAt <= Number(cutoff)))
      return true
    if (binding && cached === binding) return false
    if (!binding || cached !== null) return isDurablyRevoked(sid, userId, deviceId, mfaVerifiedAt)

    const reservation = crypto.randomUUID()
    const acquired = await sessionValkeyClient
      .set(key, reservation, {
        conditionalSet: 'onlyIfDoesNotExist',
        expiry: { type: TimeUnit.Seconds, count: 5 },
      })
      .catch(onError)
    return isDurablyRevoked(
      sid,
      userId,
      deviceId,
      mfaVerifiedAt,
      acquired ? { key, binding, reservation } : undefined,
    )
  }

  // Without a user there is no durable predicate to fall back to.
  if (!options?.userId) return (await sessionValkeyClient.get(sessionRevokedKey)) !== null
  if ((await sessionValkeyClient.get(sessionRevokedKey)) !== null) return true
  return isDurablyRevoked(sid, options.userId, options.deviceId, options.mfaVerifiedAt)
}

async function isDurablyRevoked(
  sid: string,
  userId: string,
  deviceId?: string,
  mfaVerifiedAt?: number | null,
  fill?: { key: string; binding: string; reservation: string },
): Promise<boolean> {
  const statement = sql`/* isDurablyRevoked */
    SELECT s.expires_at FROM user_sessions s JOIN users u ON u.id = s.user_id
    WHERE s.id = ${sid} AND s.user_id = ${userId}
      AND s.revoked_at IS NULL AND s.expires_at > CURRENT_TIMESTAMP
      AND s.device_token_digest IS NOT NULL AND u.deleted_at IS NULL`
  if (deviceId) statement.append(sql` AND s.device_id = ${deviceId}`)
  if (mfaVerifiedAt !== undefined)
    statement.append(
      sql` AND s.mfa_verified_at IS NOT DISTINCT FROM ${mfaVerifiedAt === null ? null : new Date(mfaVerifiedAt * 1000)}::timestamptz`,
    )
  const { rows } = await write<{ expires_at: Date }>(statement)
  const session = rows[0]
  if (!session) return true
  if (fill) {
    const until = Math.min(session.expires_at.getTime(), Date.now() + 30_000)
    await sessionValkeyClient
      .invokeScript(cacheValidSessionScript, {
        keys: [fill.key],
        args: [fill.reservation, fill.binding, String(until)],
      })
      .catch(onError)
  }
  return false
}
