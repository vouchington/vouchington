import { describe, expect, it } from 'vitest'
import { getUserVerificationState } from '@voucha/test-helpers'
import { observeUserCacheInvalidations } from '@voucha/test-helpers/services/identity-verification/event-verified-fixtures'
import { createPaymentPendingUser } from '@voucha/test-helpers/services/identity-verification/payment-pending-fixtures'
import { v7 } from 'uuid'
import {
  confirmIdentityCheckout,
  onCheckoutCompletedForIdentity,
} from '../event-session-lifecycle.mts'

describe('confirmIdentityCheckout', () => {
  it.each(['return', 'webhook'])('activates payment exactly once with %s first', async first => {
    const { user, attemptId, checkoutSessionId } = await createPaymentPendingUser()
    const invalidations = observeUserCacheInvalidations()
    const session = {
      id: checkoutSessionId,
      mode: 'payment',
      payment_status: 'paid',
      customer: { metadata: { userId: user.id } },
      metadata: {
        intent: 'identity-verification',
        user_id: user.id,
        identity_verification_attempt_id: attemptId,
      },
    }
    const confirm = async () => expect(await confirmIdentityCheckout(user.id, session)).toBe(true)
    const webhook = () => onCheckoutCompletedForIdentity('evt_paid', session)
    await (first === 'webhook' ? webhook() : confirm())
    expect(await getUserVerificationState(user.id)).toMatchObject({
      verification_status: 'identity_pending',
      pending_checkout_session_id: checkoutSessionId,
      pending_verification_session_id: null,
    })
    await (first === 'webhook' ? confirm() : webhook())
    expect(invalidations.forUser(user.id)).toEqual([[user.id]])
  })

  it.each(['user', 'customer', 'attempt', 'unpaid'])(
    'does not activate an unmatched or unpaid return (%s)',
    async reason => {
      const { user, attemptId, checkoutSessionId } = await createPaymentPendingUser()
      expect(
        await confirmIdentityCheckout(reason === 'user' ? v7() : user.id, {
          id: checkoutSessionId,
          mode: 'payment',
          payment_status: reason === 'unpaid' ? 'unpaid' : 'paid',
          customer: { metadata: { userId: reason === 'customer' ? v7() : user.id } },
          metadata: {
            intent: 'identity-verification',
            user_id: user.id,
            identity_verification_attempt_id: reason === 'attempt' ? v7() : attemptId,
          },
        }),
      ).toBe(reason === 'unpaid')
      expect((await getUserVerificationState(user.id))?.verification_status).toBe('payment_pending')
    },
  )
})
