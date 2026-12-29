import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { STRIPE_PROVIDER_ENVIRONMENT } from '@voucha/config'
import { createTestMembership, createTestUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import * as stripeInvoices from '@modules/stripe/invoices'
import * as stripeRefunds from '@modules/stripe/refunds'
import * as reconciliation from '../../../services/memberships/refund-reconciliation/reconcile.mts'

const resolve = (operationId: string) =>
  `/api/v1/memberships/refund-operations/${operationId}/resolution`

describe('POST /api/v1/memberships/refund-operations/:operationId/resolution', () => {
  async function signIn(options: { administrator?: boolean } = {}) {
    const user = await createTestUser(options)
    const request = createRequest()
    await request.authenticateAs(user)
    return request
  }

  it('requires a signed-in administrator', async () => {
    await createRequest().post(resolve(randomUUID())).send({ reason: 'lost_dispute' }).expect(401)
    const member = await signIn()
    await member.post(resolve(randomUUID())).send({ reason: 'lost_dispute' }).expect(403)
  })

  it('accepts only a reason from the closed set', async () => {
    const administrator = await signIn({ administrator: true })
    await administrator.post(resolve(randomUUID())).send({ reason: 'other' }).expect(422)
  })

  it('answers 404 for an unknown operation', async () => {
    const administrator = await signIn({ administrator: true })
    const missing = await administrator
      .post(resolve(randomUUID()))
      .send({ reason: 'lost_dispute' })
      .expect(404)
    expect(missing.body.code).toBe('MEMBERSHIP_REFUND_NOT_FOUND')
  })

  it('ends the replay of a closed refund request instead of reporting it as reconciling', async () => {
    const administrator = await signIn({ administrator: true })
    const member = await createTestUser()
    const chargeId = `ch_closed_${randomUUID()}`
    await createTestMembership({
      user_id: member.id,
      stripe_subscription_id: `sub_closed_${randomUUID()}`,
      provider_application_id: 'voucha-web',
      provider_environment: STRIPE_PROVIDER_ENVIRONMENT,
    })
    const invoiceId = `in_closed_${randomUUID()}`
    vi.spyOn(stripeInvoices, 'listStripeSubscriptionInvoices').mockResolvedValue({
      data: [
        {
          status: 'paid',
          id: invoiceId,
          amount_paid: 1000,
          currency: 'usd',
          created: 1_700_000_000,
          description: null,
          payments: {
            data: [{ amount_paid: 1000, payment: { type: 'charge', charge: chargeId } }],
          },
        },
      ],
    } as never)
    vi.spyOn(stripeRefunds, 'createStripeRefund').mockRejectedValue(new Error('Stripe is down'))
    const reconcile = vi.spyOn(reconciliation, 'reconcileMembershipRefundOperation')
    const body = {
      user_id: member.id,
      charge_id: chargeId,
      invoice_id: invoiceId,
      reason: 'requested',
      idempotency_key: randomUUID(),
    }
    await administrator.post('/api/v1/memberships/refunds').send(body).expect(202)

    const panel = await administrator
      .get(`/api/v1/memberships/refundable-charges?user_id=${member.id}`)
      .expect(200)
    expect(panel.body.operations).toEqual([
      expect.objectContaining({
        id: reconcile.mock.calls[0]![0].id,
        stopped: false,
        cancellation_pending: false,
      }),
    ])
    await administrator
      .post(resolve(reconcile.mock.calls[0]![0].id))
      .send({ reason: 'refunded_outside_app' })
      .expect(204)

    const replay = await administrator.post('/api/v1/memberships/refunds').send(body).expect(409)
    expect(replay.body).toMatchObject({ code: 'MEMBERSHIP_REFUND_CLOSED' })
  })
})
