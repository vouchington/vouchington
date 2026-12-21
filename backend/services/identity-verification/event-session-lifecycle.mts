import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { invalidate } from '@services/entity-cache/invalidate'
export {
  onCheckoutAbortedForIdentity,
  onVerificationSessionCanceled,
} from './event-session-terminal.mts'

type IdentityCheckout = {
  id: string
  mode: string
  payment_status: string
  customer: string | null | { deleted: true } | { metadata: Record<string, string> }
  metadata: Record<string, string> | null
}

export async function confirmIdentityCheckout(
  currentUserId: string,
  session: IdentityCheckout,
): Promise<boolean> {
  const { customer, metadata } = session
  const attemptId = metadata?.identity_verification_attempt_id
  if (
    session.mode !== 'payment' ||
    !customer ||
    typeof customer === 'string' ||
    !('metadata' in customer) ||
    customer.metadata.userId !== currentUserId ||
    metadata?.intent !== 'identity-verification' ||
    metadata.user_id !== currentUserId ||
    !attemptId
  )
    return false

  await using transaction = await beginTransaction()
  const { rowCount } = await transaction(sql`/* confirmIdentityCheckout */
    SELECT 1 FROM identity_verification_attempts
    WHERE checkout_session_id = ${session.id} AND id::text = ${attemptId}
      AND user_id = ${currentUserId} AND released_at IS NULL
  `)
  await transaction.commit()
  if (!rowCount) return false
  await activateIdentityPayment(currentUserId, session.id, session.payment_status)
  return true
}

export async function onCheckoutCompletedForIdentity(
  _eventId: string,
  eventData: Record<string, unknown>,
): Promise<void> {
  const metadata = eventData.metadata as Record<string, string> | undefined
  if (
    metadata?.intent !== 'identity-verification' ||
    !metadata.user_id ||
    typeof eventData.id !== 'string'
  )
    return
  await activateIdentityPayment(metadata.user_id, eventData.id, eventData.payment_status)
}

// Both deliveries claim the payment. The separate document session is created only
// when the user chooses Continue, so returning from Checkout needs one Stripe read.
async function activateIdentityPayment(
  userId: string,
  checkoutSessionId: string,
  paymentStatus: unknown,
) {
  if (paymentStatus !== 'paid' && paymentStatus !== 'no_payment_required') return
  await using transaction = await beginTransaction()
  const { rowCount } = await transaction(sql`/* activateIdentityPayment */
    UPDATE users
    SET verification_status = 'identity_pending',
        pending_checkout_session_id = ${checkoutSessionId},
        pending_verification_session_id = NULL
    WHERE id = ${userId} AND deleted_at IS NULL
      AND verification_status = 'payment_pending'
      AND pending_verification_session_id = ${checkoutSessionId}
      AND EXISTS (
        SELECT 1 FROM identity_verification_attempts
        WHERE user_id = ${userId} AND checkout_session_id = ${checkoutSessionId}
          AND released_at IS NULL
      )
  `)
  await transaction.commit()
  if (rowCount) await invalidate.users(userId)
}

/**
 * Called when identity.verification_session.requires_input fires.
 * In Stripe Identity, requires_input is recoverable — the user can retry document
 * upload on the same VerificationSession without a new payment.
 * We keep the status as identity_pending and invalidate the cache so the frontend
 * can prompt the user to resume. The session URL endpoint fetches a fresh URL.
 * Stripe may clear metadata on redacted sessions, so we match by session ID.
 */
export async function onVerificationSessionRequiresInput(
  _eventId: string,
  eventData: Record<string, unknown>,
): Promise<void> {
  const sessionId = eventData.id as string | undefined
  if (!sessionId) return

  await using transaction = await beginTransaction()
  const { rows } = await transaction(sql`/* onVerificationSessionRequiresInput */
      SELECT id FROM users
      WHERE deleted_at IS NULL
        AND verification_status = 'identity_pending'
        AND pending_verification_session_id = ${sessionId}
      LIMIT 1
    `)
  await transaction.commit()

  await Promise.all((rows as { id: string }[]).map(row => invalidate.users(row.id)))
}
