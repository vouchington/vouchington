import { randomBytes } from 'node:crypto'
import {
  consumeAuthenticationChallenge,
  putAuthenticationChallenge,
} from '@services/authentication-challenges'
import { createCodedError } from '@vouchington/sentry'
import { SESSION_REFRESH_REUSED } from '@modules/on-error/error-codes'
import { revokeAuthenticatedSession } from './user-session-revocation.mts'
import {
  assertActiveDeviceAuthority,
  isPreviousWebDeviceTokenInGrace,
  readSessionDeviceAuthority,
  type SessionDeviceAuthorityRow,
} from './device-authority.mts'
import {
  parseDeviceBoundSessionBinding,
  type WebSessionAuthority,
  type DbscChallenge,
} from './dbsc-state-schema.mts'
import { sessionAuthorityRequired } from './dbsc-errors.mts'

export type { WebSessionAuthority, DbscChallenge } from './dbsc-state-schema.mts'
export { sessionAuthorityRequired } from './dbsc-errors.mts'

export const CHALLENGE_SECONDS = 300

export interface WebSessionAuthorityIdentity {
  uid: string
  did: string
  sid: string
  uaHash: string
  ja4Hash?: string
  deviceExpiresAt: number
  deviceIssuedAt: number
  deviceTokenDigest: string
}

export async function readWebSessionAuthority(
  expected: WebSessionAuthorityIdentity,
): Promise<{ authority: WebSessionAuthority; raw: string }> {
  const row = await readSessionDeviceAuthority(expected.sid)
  const authority = authorityForRow(row, expected)
  if (
    row!.device_token_digest !== expected.deviceTokenDigest &&
    !isPreviousWebDeviceTokenInGrace(row!, expected.deviceTokenDigest)
  ) {
    await revokeAuthenticatedSession(expected.uid, expected.sid)
    throw reusedDeviceCredential()
  }
  return { authority, raw: authoritySnapshot(row!, authority) }
}

export async function issueDbscChallenge(challenge: DbscChallenge): Promise<string> {
  const nonce = randomBytes(32).toString('base64url')
  await putAuthenticationChallenge(
    getDbscChallengeKey(challenge.sid, nonce),
    JSON.stringify(challenge),
    CHALLENGE_SECONDS,
  )
  return nonce
}

/**
 * The session check finishes before the challenge is used up, in its own statement and transaction.
 * `rotateAuthenticatedDeviceToken` rechecks the session afterwards: it refuses one revoked in between.
 * After a renewal in between, it returns the current credential within the grace window.
 */
export async function consumeDbscChallenge(options: {
  nonce: string
  challenge: DbscChallenge
  expectedState: string
  expected: WebSessionAuthorityIdentity
}): Promise<'consumed' | 'missing' | 'changed'> {
  if (!/^[A-Za-z0-9_-]{43}$/u.test(options.nonce)) return 'missing'
  const { raw } = await readWebSessionAuthority(options.expected)
  if (raw !== options.expectedState) return 'changed'
  const value = await consumeAuthenticationChallenge(
    getDbscChallengeKey(options.challenge.sid, options.nonce),
  )
  return value === JSON.stringify(options.challenge) ? 'consumed' : 'missing'
}

/** The session is part of the key, so another session cannot find or use up the challenge. */
export function getDbscChallengeKey(sid: string, nonce: string): string {
  return `dbsc:${sid}:${nonce}`
}

function authorityForRow(
  row: SessionDeviceAuthorityRow | null,
  expected: WebSessionAuthorityIdentity,
): WebSessionAuthority {
  assertActiveDeviceAuthority(row, expected)
  const binding = row.device_token_binding
  if (
    binding?.client !== 'web' ||
    !row.device_token_issued_at ||
    !row.device_token_digest ||
    !row.device_token_encrypted ||
    binding.ua_hash !== expected.uaHash ||
    binding.ja4_hash !== expected.ja4Hash ||
    Math.floor(row.expires_at.getTime() / 1000) !== expected.deviceExpiresAt ||
    Math.floor(row.device_token_issued_at.getTime() / 1000) !== expected.deviceIssuedAt
  )
    throw sessionAuthorityRequired()
  const deviceBound =
    row.device_bound_session_binding === null
      ? null
      : parseDeviceBoundSessionBinding(row.device_bound_session_binding)
  return {
    uid: row.user_id,
    did: row.device_id,
    sid: row.id,
    deviceExpiresAt: expected.deviceExpiresAt,
    deviceIssuedAt: expected.deviceIssuedAt,
    client: 'web',
    uaHash: binding.ua_hash,
    ...(binding.ja4_hash && { ja4Hash: binding.ja4_hash }),
    kind: deviceBound ? 'bound' : 'unbound',
    ...(deviceBound && { origin: deviceBound.origin, publicKey: deviceBound.publicKey }),
  }
}

function authoritySnapshot(row: SessionDeviceAuthorityRow, authority: WebSessionAuthority): string {
  return JSON.stringify({
    authority,
    digest: row.device_token_digest,
    binding: row.device_bound_session_binding,
  })
}

function reusedDeviceCredential(): Error {
  return createCodedError(
    401,
    'Device credential was already used for renewal',
    SESSION_REFRESH_REUSED,
  )
}
