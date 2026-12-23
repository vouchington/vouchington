import type { VerifiedLoginFirstFactor } from '@services/oauth-accounts/login-admission'
import { randomUUID } from 'node:crypto'
import {
  consumeAuthenticationChallenge,
  putAuthenticationChallenge,
  readAuthenticationChallenge,
} from '@services/authentication-challenges'
import { RateLimiter } from '@data-stores/valkey-rate-limiter'
import onError from '@modules/on-error'
import type { DeviceClass } from '@services/jwt-session'
import { isUUID } from '@ts-shared/utils/validation-core'

const LOGIN_ATTEMPT_TTL_SECONDS = 300 // 5 minutes
const KEY_PREFIX = 'mfa-login-attempt'
const FAILED_ATTEMPT_THRESHOLD = 6

const failedMfaLoginAttemptRateLimiter = new RateLimiter({
  prefix: 'mfa-login-attempt-failures',
  ttlSeconds: LOGIN_ATTEMPT_TTL_SECONDS,
})

export type LoginAttempt = {
  firstFactor: VerifiedLoginFirstFactor
  userId: string
  deviceId: string
  sessionId: string
  mergeAnonymousHistory?: boolean
  deviceClass?: DeviceClass
  authOrigin?: 'web' | 'native'
}

export async function createLoginAttempt(
  attempt: LoginAttempt,
  options: { id?: string } = {},
): Promise<string> {
  const id = options.id ?? randomUUID()
  if (!isUUID(id)) throw new Error('MFA login attempt ID must be a UUID')
  await putAuthenticationChallenge(
    `${KEY_PREFIX}:${id}`,
    JSON.stringify(attempt),
    LOGIN_ATTEMPT_TTL_SECONDS,
  )
  return id
}

export async function getAndDeleteLoginAttempt(attemptId: string): Promise<LoginAttempt | null> {
  if (!isUUID(attemptId)) return null

  const result = await consumeAuthenticationChallenge(`${KEY_PREFIX}:${attemptId}`)
  if (result === null) return null
  return JSON.parse(result) as LoginAttempt
}

export async function peekLoginAttempt(attemptId: string): Promise<LoginAttempt | null> {
  if (!isUUID(attemptId)) return null

  const result = await readAuthenticationChallenge(`${KEY_PREFIX}:${attemptId}`)
  if (result === null) return null
  return JSON.parse(result) as LoginAttempt
}

export async function countMfaLoginAttempt(
  attemptId: string,
  attempt: LoginAttempt,
): Promise<boolean> {
  if (!isUUID(attemptId)) return false

  try {
    // addAndCheck rejects inclusively; all declared verification attempts remain usable.
    const result = await failedMfaLoginAttemptRateLimiter.addAndCheck(
      getMfaLoginAttemptRateLimitIds(attemptId, attempt),
      FAILED_ATTEMPT_THRESHOLD + 1,
      LOGIN_ATTEMPT_TTL_SECONDS,
    )
    return result.limited
  } catch (err) /* v8 ignore next 3 */ {
    onError(err instanceof Error ? err : new Error(String(err)))
    return false
  }
}

export async function clearMfaLoginAttempts(
  attemptId: string,
  attempt: LoginAttempt,
): Promise<void> {
  try {
    await failedMfaLoginAttemptRateLimiter.delete(
      ...getMfaLoginAttemptRateLimitIds(attemptId, attempt),
    )
  } catch (err) {
    onError(err instanceof Error ? err : new Error(String(err)))
  }
}

function getMfaLoginAttemptRateLimitIds(attemptId: string, attempt: LoginAttempt): string[] {
  return [
    `attempt:${attemptId}`,
    `uid:${attempt.userId}`,
    `did:${attempt.deviceId}`,
    `sid:${attempt.sessionId}`,
  ]
}
