import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { invalidate } from '@services/entity-cache/invalidate'
import { stripeIdentityProvider } from './stripe-identity.mts'
import {
  abandonIdentityVerificationProviderSession,
  beginIdentityVerificationProviderSession,
  consumeIdentityVerificationAttempt,
  releaseIdentityVerificationAttempt,
} from './attempts.mts'
type SessionLifecycleDependencies = {
  createVerificationSession: typeof stripeIdentityProvider.createVerificationSession
}

export async function createPendingIdentitySession(
  userId: string,
  dependencies?: Partial<SessionLifecycleDependencies>,
): Promise<string | null> {
  const createVerificationSession =
    dependencies?.createVerificationSession ?? stripeIdentityProvider.createVerificationSession
  const publicUrl = process.env.PUBLIC_URL
  if (!publicUrl) throw new Error('PUBLIC_URL environment variable is not configured')

  await using preTransaction = await beginTransaction()
  const {
    rows: [user],
  } = await preTransaction<{
    pending_checkout_session_id: string | null
  }>(sql`/* createPendingIdentitySession */
    SELECT pending_checkout_session_id FROM users
    WHERE id = ${userId} AND deleted_at IS NULL
      AND verification_status = 'identity_pending'
      AND pending_verification_session_id IS NULL
  `)
  await preTransaction.commit()
  const checkoutSessionId = user?.pending_checkout_session_id
  if (!checkoutSessionId) return null
  const returnUrl = `${publicUrl}/my/identity-verification`

  await beginIdentityVerificationProviderSession(checkoutSessionId)
  await using guardTransaction = await beginTransaction()
  const { rows: currentRows } = await guardTransaction(
    sql`/* createPendingIdentitySession:post-reservation-guard */
      SELECT id FROM users
      WHERE id = ${userId}
        AND deleted_at IS NULL
        AND verification_status = 'identity_pending'
        AND pending_checkout_session_id = ${checkoutSessionId}
        AND pending_verification_session_id IS NULL
      LIMIT 1
    `,
  )
  await guardTransaction.commit()
  if (!currentRows.length) {
    await abandonIdentityVerificationProviderSession(checkoutSessionId)
    await releaseIdentityVerificationAttempt(checkoutSessionId)
    return null
  }
  // The provider may accept this idempotent request before a network error reaches us.
  // Keep the durable creation fence on failure so replay reconciles with the same key.
  const session = await createVerificationSession({
    userId,
    returnUrl,
    checkoutSessionId,
    idempotencyKey: checkoutSessionId,
  })

  // Provider-session creation is the irreversible boundary. Consume the reservation
  // before exposing the session, while an abandoned Checkout remains releasable.
  await consumeIdentityVerificationAttempt(checkoutSessionId, session.sessionId)

  // Only the first concurrent Continue request can attach the provider session.
  await using claimTransaction = await beginTransaction()
  const { rowCount } = await claimTransaction(
    sql`/* createPendingIdentitySession:claim-and-persist */
      UPDATE users
      SET pending_verification_session_id = ${session.sessionId}
      WHERE id = ${userId}
        AND deleted_at IS NULL
        AND verification_status = 'identity_pending'
        AND pending_checkout_session_id = ${checkoutSessionId}
        AND pending_verification_session_id IS NULL
    `,
  )
  await claimTransaction.commit()

  if (!rowCount) return null

  await invalidate.users(userId)
  return session.url
}
