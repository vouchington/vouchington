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

const inFlight = new Map<string, Promise<string | null>>()

type SessionLifecycleDependencies = {
  getVerificationSessionUrl: typeof stripeIdentityProvider.getVerificationSessionUrl
  createVerificationSession: typeof stripeIdentityProvider.createVerificationSession
}

export async function createPendingIdentitySession(
  userId: string,
  dependencies?: Partial<SessionLifecycleDependencies>,
): Promise<string | null> {
  const getUrl =
    dependencies?.getVerificationSessionUrl ?? stripeIdentityProvider.getVerificationSessionUrl
  await using preTransaction = await beginTransaction()
  const {
    rows: [user],
  } = await preTransaction<{
    pending_checkout_session_id: string | null
    pending_verification_session_id: string | null
  }>(sql`/* createPendingIdentitySession */
    SELECT pending_checkout_session_id, pending_verification_session_id FROM users
    WHERE id = ${userId} AND deleted_at IS NULL
      AND verification_status = 'identity_pending'
  `)
  await preTransaction.commit()
  const checkoutSessionId = user?.pending_checkout_session_id
  if (!checkoutSessionId) return null
  if (user.pending_verification_session_id)
    return await getUrl(user.pending_verification_session_id)
  const key = `${userId}:${checkoutSessionId}`
  const pending = inFlight.get(key)
  if (pending) return await pending
  const creation = attachSession(userId, checkoutSessionId, {
    getVerificationSessionUrl: getUrl,
    createVerificationSession:
      dependencies?.createVerificationSession ?? stripeIdentityProvider.createVerificationSession,
  })
  inFlight.set(key, creation)
  try {
    return await creation
  } finally {
    inFlight.delete(key)
  }
}

async function attachSession(
  userId: string,
  checkoutSessionId: string,
  { createVerificationSession, getVerificationSessionUrl }: SessionLifecycleDependencies,
) {
  const publicUrl = process.env.PUBLIC_URL
  if (!publicUrl) throw new Error('PUBLIC_URL environment variable is not configured')
  const returnUrl = `${publicUrl}/my/identity-verification`

  await beginIdentityVerificationProviderSession(checkoutSessionId)
  const current = await readPendingSession(userId, checkoutSessionId)
  if (current?.pending_verification_session_id)
    return getVerificationSessionUrl(current.pending_verification_session_id)
  if (!current) {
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

  if (!rowCount) {
    const winner = await readPendingSession(userId, checkoutSessionId)
    const id = winner?.pending_verification_session_id
    if (!id) return null
    return id === session.sessionId ? session.url : await getVerificationSessionUrl(id)
  }

  await invalidate.users(userId)
  return session.url
}

async function readPendingSession(userId: string, checkoutSessionId: string) {
  await using guardTransaction = await beginTransaction()
  const {
    rows: [current],
  } = await guardTransaction<{ pending_verification_session_id: string | null }>(
    sql`/* createPendingIdentitySession:post-reservation-guard */
      SELECT pending_verification_session_id FROM users
      WHERE id = ${userId}
        AND deleted_at IS NULL
        AND verification_status = 'identity_pending'
        AND pending_checkout_session_id = ${checkoutSessionId}
      LIMIT 1
    `,
  )
  await guardTransaction.commit()
  return current
}
