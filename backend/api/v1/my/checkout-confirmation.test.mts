import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createPaymentPendingUser } from '@voucha/test-helpers/services/identity-verification/payment-pending-fixtures'
import * as checkout from '@modules/stripe/checkout'

const path = '/api/v1/my/checkout-confirmation'

describe('POST /api/v1/my/checkout-confirmation', () => {
  afterEach(() => vi.restoreAllMocks())

  it('requires an authenticated return with a Checkout ID before calling Stripe', async () => {
    const retrieve = vi.spyOn(checkout, 'retrieveCheckoutSession').mockResolvedValue(null)
    const request = createRequest()
    await request.post(path).send({ flow: 'identity', session_id: 'cs_test_123' }).expect(401)
    const { user } = await createPaymentPendingUser()
    await request.authenticateAs(user)
    await request.post(path).send({ flow: 'identity', session_id: 'cs_../other' }).expect(422)
    await request.get('/api/v1/my/identity-verification').expect(200)
    expect(retrieve).not.toHaveBeenCalled()
  })

  it.each(['paid', 'unpaid'])(
    'reads Stripe once and exposes the %s result on the next read',
    async payment_status => {
      const { user, attemptId, checkoutSessionId } = await createPaymentPendingUser()
      const request = createRequest()
      await request.authenticateAs(user)
      const retrieve = vi.spyOn(checkout, 'retrieveCheckoutSession').mockResolvedValue({
        id: checkoutSessionId,
        mode: 'payment',
        payment_status,
        customer: { metadata: { userId: user.id } },
        metadata: {
          intent: 'identity-verification',
          user_id: user.id,
          identity_verification_attempt_id: attemptId,
        },
      } as never)
      await request
        .post(path)
        .send({ flow: 'identity', session_id: checkoutSessionId })
        .expect(200, { pending: payment_status === 'unpaid' })
      const state = await request.get('/api/v1/my/identity-verification').expect(200)
      expect(state.body.verification_status).toBe(
        payment_status === 'paid' ? 'identity_pending' : 'payment_pending',
      )
      expect(retrieve).toHaveBeenCalledExactlyOnceWith(checkoutSessionId)
    },
  )
})
