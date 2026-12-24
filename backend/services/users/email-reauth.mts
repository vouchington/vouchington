import assert from 'http-assert'
import type { AccountChangeSession } from '@services/mfa/active-account-session'
import { runWithTransaction } from '@data-stores/psql'
import { createReAuthToken } from '@services/mfa/re-auth'
import onError from '@modules/on-error'
import { releaseReAuthEmailCodeRequestSlot } from './email-auth-rate-limits.mts'
import { verifyEmailAddressLoginToken } from './authentication.mts'

/** OTP consumption and its scoped account-change proof commit together. */
export async function completeEmailReAuth(
  currentUserId: string,
  session: AccountChangeSession,
  emailAddress: string,
  code: string,
): Promise<string> {
  // The scoped verifier acquires the live actor fences before consuming the OTP.
  const { token, codeHash } = await runWithTransaction(undefined, async query => {
    const result = await verifyEmailAddressLoginToken(
      emailAddress,
      code,
      { purpose: 're_auth', currentUserId, session },
      { query },
    )
    assert(result.success, 401, 'Invalid or expired verification code')
    const proof = await createReAuthToken(currentUserId, session, query)
    return { token: proof, codeHash: result.tokenHash }
  })
  // A used code frees the session's resend interval; an unused or failed one keeps it. The code is
  // already spent, so a failed release must not hide the proof from the caller.
  await releaseReAuthEmailCodeRequestSlot(session.sid, codeHash).catch(onError)
  return token
}
