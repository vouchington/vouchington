import { Batch } from '@valkey/valkey-glide'
import { v7 } from 'uuid'
import { sessionValkeyClient } from '@data-stores/valkey/clients'
import { assertSessionClientBinding, isSessionClientBindingError } from './client-binding.mts'
import { getJwtRevokedKey, getJwtUserRevokedBeforeKey } from './constants.mts'
import { verifyDeviceAndSessionTokens } from './verify.mts'

// Attribution only. Never authorize a request with these IDs. The full request session
// can reload roles and session validity from Postgres, which ingestion must never do.
export async function resolveEventSession(
  deviceToken: string | undefined,
  sessionToken: string | undefined,
  userAgent: string | undefined,
  ja4: string | undefined,
): Promise<{ sid: string; uid: string | null }> {
  const pair =
    deviceToken &&
    sessionToken &&
    (await verifyDeviceAndSessionTokens({ deviceToken, sessionToken }))
  if (!pair) return { sid: v7(), uid: null }
  try {
    assertSessionClientBinding(pair, userAgent, ja4)
  } catch (err) {
    if (!isSessionClientBindingError(err)) throw err
    return { sid: v7(), uid: null }
  }
  const { sid, uid, device_iat } = pair
  if (!uid) return { sid, uid: null }
  const markers = await sessionValkeyClient.exec(
    new Batch(false).get(getJwtRevokedKey(sid)).get(getJwtUserRevokedBeforeKey(uid)),
    true,
  )
  if (!markers || markers.length !== 2) throw new Error('Missing event session revocation markers')
  const [revoked, cutoff] = markers
  if (
    revoked !== null ||
    (cutoff !== null && !(device_iat !== undefined && device_iat > Number(cutoff)))
  ) {
    return { sid: v7(), uid: null }
  }
  return { sid, uid }
}
