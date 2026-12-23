import { write } from '@data-stores/psql'
import type { ReAuthenticationClaim } from '../services/mfa/recent-authentication.mts'
import { createTestAccountChangeActor, createTestAccountChangeProof } from './account-change.mts'

/** A real session and unused proof for the member, as the confirmation dialog would yield them. */
export async function createTestReAuthenticationClaim(
  userId: string,
): Promise<ReAuthenticationClaim & { reAuthToken: string }> {
  const { session } = await createTestAccountChangeActor(userId)
  const reAuthToken = await createTestAccountChangeProof(userId, session)
  return { userId, session, reAuthToken }
}

/** Ages the session's unused proof past its lifetime without waiting for it. */
export async function expireTestAccountChangeProof(sessionId: string): Promise<void> {
  await write(
    `/* expireTestAccountChangeProof */ UPDATE user_sessions
     SET account_change_proof_expires_at = clock_timestamp() - INTERVAL '1 second'
     WHERE id = $1 AND account_change_proof_hash IS NOT NULL`,
    [sessionId],
  )
}

/** Drops a claim's session, for fixtures that must not leave the member signed in. */
export async function discardTestAccountChangeSession(sessionId: string): Promise<void> {
  await write(`/* discardTestAccountChangeSession */ DELETE FROM user_sessions WHERE id = $1`, [
    sessionId,
  ])
}
