import { TimeUnit } from '@valkey/valkey-glide'
import createHttpError from 'http-errors'
import { getRateLimitIp } from '@ts-shared/utils/rate-limit-ip'
import { sessionValkeyClient } from '@data-stores/valkey/clients'
import { unlinkIfValueMatches } from '@data-stores/valkey/conditional'
import { RateLimiter } from '@data-stores/valkey-rate-limiter'
import onError from '@modules/on-error'
import { sanitizeEmailAddress, validateEmailAddress } from '@services/email-address-validator'
import { getEmailCodeRequestMinIntervalSeconds } from './email-auth-limits-config.mts'

const emailTokenRateLimiter = new RateLimiter({
  prefix: 'email-address-login-token',
  ttlSeconds: 60,
})
const EMAIL_LOGIN_VERIFY_RATE_LIMIT_PREFIX = 'email-address-login-verify'
const EMAIL_LOGIN_VERIFY_RATE_LIMIT_THRESHOLD = 10
const EMAIL_LOGIN_VERIFY_RATE_LIMIT_TTL_SECONDS = 60
const emailLoginVerifyRateLimiter = new RateLimiter({
  prefix: EMAIL_LOGIN_VERIFY_RATE_LIMIT_PREFIX,
  ttlSeconds: EMAIL_LOGIN_VERIFY_RATE_LIMIT_TTL_SECONDS,
})

const loginCodeIntervalLimiter = new RateLimiter({
  prefix: 'email-address-login-code-interval',
  ttlSeconds: 60,
})
const reAuthCodeIntervalLimiter = new RateLimiter({
  prefix: 'email-address-re-auth-code-interval',
  ttlSeconds: 60,
})

type EmailAuthenticationRateLimitIdentity = {
  emailAddress: string
  ip?: string
  deviceId?: string
  sessionId?: string
}

export async function assertEmailTokenRequestAllowed(
  identity: EmailAuthenticationRateLimitIdentity,
): Promise<void> {
  const { limited } = await emailTokenRateLimiter.addAndCheck(getRateLimitIds(identity), 5)
  if (limited) throw createHttpError(429, 'Too many requests. Please try again later.')
}

export async function assertEmailTokenVerificationAllowed(
  identity: EmailAuthenticationRateLimitIdentity,
): Promise<void> {
  const { limited } = await emailLoginVerifyRateLimiter.addAndCheck(
    getRateLimitIds(identity),
    EMAIL_LOGIN_VERIFY_RATE_LIMIT_THRESHOLD,
  )
  if (limited) throw createHttpError(429, 'Too many requests. Please try again later.')
}

function getRateLimitIds(identity: EmailAuthenticationRateLimitIdentity): string[] {
  const ip = identity.ip && getRateLimitIp(identity.ip)
  return [identity.emailAddress, ip, identity.deviceId, identity.sessionId].filter(
    (id): id is string => typeof id === 'string',
  )
}

/**
 * Takes the one slot per interval for this email (login) or session (re-auth). `consume` charges
 * nothing when it refuses, so a refused request never extends the interval; it runs from the last
 * admitted send. Returns the interval so the response can tell clients when they may resend.
 */
export async function reserveEmailCodeRequestSlot(
  scope: 'login' | 'reauth',
  id: string,
): Promise<{ resendAfterSeconds: number }> {
  const resendAfterSeconds = getEmailCodeRequestMinIntervalSeconds()
  if (resendAfterSeconds === 0) return { resendAfterSeconds }
  const limiter = scope === 'login' ? loginCodeIntervalLimiter : reAuthCodeIntervalLimiter
  // Threshold 2 with cost 1 admits the first request and refuses a second inside the interval.
  const { limited, retryAfterMs } = await limiter.consume([id], {
    threshold: 2,
    cost: 1,
    ttlSeconds: resendAfterSeconds,
  })
  if (limited) {
    throw createHttpError(429, 'Please wait before requesting another code.', {
      code: 'email_code_recently_sent',
      retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
    })
  }
  // A new slot belongs to no code until one is issued, so an older code cannot free it.
  if (scope === 'reauth') await sessionValkeyClient.unlink([reAuthSlotCodeKey(id)]).catch(onError)
  return { resendAfterSeconds }
}

function reAuthSlotCodeKey(sessionId: string): string {
  return `voucha:email-re-auth-slot-code:${sessionId}`
}

/** Names the code that the session's current re-auth interval slot was spent on. */
export async function bindReAuthEmailCodeRequestSlot(
  sessionId: string,
  codeHash: string,
): Promise<void> {
  const seconds = getEmailCodeRequestMinIntervalSeconds()
  if (seconds === 0) return
  await sessionValkeyClient.set(reAuthSlotCodeKey(sessionId), codeHash, {
    expiry: { type: TimeUnit.Seconds, count: seconds },
  })
}

/**
 * Frees the session's re-auth interval slot once the code it was spent on is used, so the next
 * confirmation sends a new code at once. Unused codes, and newer sends, keep the interval.
 */
export async function releaseReAuthEmailCodeRequestSlot(
  sessionId: string,
  codeHash: string,
): Promise<void> {
  const spentOnThisCode = await unlinkIfValueMatches(reAuthSlotCodeKey(sessionId), codeHash, {
    client: sessionValkeyClient,
  })
  if (spentOnThisCode) await reAuthCodeIntervalLimiter.delete(sessionId)
}

async function validateThenReserveReAuthSlot(
  rawEmailAddress: string,
  sessionId: string,
): Promise<{ emailAddress: string; resendAfterSeconds: number }> {
  const emailAddress = await validateEmailAddress(rawEmailAddress)
  const { resendAfterSeconds } = await reserveEmailCodeRequestSlot('reauth', sessionId)
  return { emailAddress, resendAfterSeconds }
}

/**
 * Re-auth send: the 5-per-minute limits first, then address validation, then the one-slot-per-
 * interval session gate, so a rejected address never burns the interval. Returns the validated
 * address to send to.
 */
export async function reserveReAuthEmailCodeRequest(
  identity: EmailAuthenticationRateLimitIdentity & { sessionId: string },
): Promise<{ emailAddress: string; resendAfterSeconds: number }> {
  await assertEmailTokenRequestAllowed({
    ...identity,
    emailAddress: sanitizeEmailAddress(identity.emailAddress),
  })
  return validateThenReserveReAuthSlot(identity.emailAddress, identity.sessionId)
}
