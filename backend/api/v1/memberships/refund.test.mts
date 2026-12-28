import { createTestStripeRefundInvalidRequest } from '@voucha/test-helpers/stripe-refund-rejection'
import { recordMembershipRefundEvent } from '@services/memberships/refunds'
import { randomUUID } from 'node:crypto'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { STRIPE_PROVIDER_ENVIRONMENT } from '@voucha/config'
import { createTestMembership, createTestUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import * as stripeInvoices from '@modules/stripe/invoices'
import * as stripeRefunds from '@modules/stripe/refunds'
import { getTestMembershipRefunds } from '@voucha/test-helpers/entities/membership-refund-event-state'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { membershipWorkConfig } from '../../../services/memberships/work-limits.mts'
import * as claims from '../../../services/memberships/refund-reconciliation/administrator-request.mts'
import * as reconciliation from '../../../services/memberships/refund-reconciliation/reconcile.mts'
import {
  leaseDueRefundReconciliation,
  recordRefundReconciliationAttempt,
} from '../../../services/memberships/refund-reconciliation/ledger.mts'
import { makeRefundOperationDueForTest } from '../../../test-helpers/entities/membership-refund-reconciliation-state.mts'
import type { PrivateUser } from '@services/users/types'

describe('POST /api/v1/memberships/refunds', () => {
  let admin: PrivateUser

  beforeAll(async () => {
    admin = await createTestUser({ administrator: true })
  })

  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('returns the completed union after persisting the durable refund receipt', async () => {
    const fixture = await seedRefundableMembership()
    vi.spyOn(stripeInvoices, 'listStripeSubscriptionInvoices').mockResolvedValue(
      fakeInvoiceList(fixture),
    )
    vi.spyOn(stripeRefunds, 'createStripeRefund').mockResolvedValue(
      fakeStripeRefund(fixture, 'succeeded'),
    )
    const request = createRequest()
    await request.authenticateAs(admin)

    const response = await request
      .post('/api/v1/memberships/refunds')
      .send(refundRequest(fixture))
      .expect(201)

    expect(response.headers['retry-after']).toBeUndefined()
    expect(response.body).toEqual({
      outcome: 'completed',
      refund: { id: expect.any(String) },
      cancellation_status: 'not_requested',
    })
    expect(await getTestMembershipRefunds(fixture.target.id)).toEqual([
      expect.objectContaining({
        amount: { amount: 1000, currency: 'usd' },
        source: 'admin',
        stripe_charge_id: fixture.chargeId,
        stripe_refund_id: fixture.refundId,
      }),
    ])
  })

  it('returns 202 with Retry-After and exact replays do not create another refund', async () => {
    const fixture = await seedRefundableMembership()
    const listInvoices = vi
      .spyOn(stripeInvoices, 'listStripeSubscriptionInvoices')
      .mockResolvedValue(fakeInvoiceList(fixture))
    const createRefund = vi
      .spyOn(stripeRefunds, 'createStripeRefund')
      .mockResolvedValue(fakeStripeRefund(fixture, 'pending'))
    const request = createRequest()
    await request.authenticateAs(admin)
    const body = refundRequest(fixture)

    const first = await request.post('/api/v1/memberships/refunds').send(body).expect(202)
    const member = createRequest()
    await member.authenticateAs(fixture.target)
    const overview = await member.get('/api/v1/memberships/me').expect(200)
    // Scheduling the retry records failed_at on this attempt, but the refund itself is not over.
    expect(overview.body.pending.financial_operations).toEqual([
      {
        id: expect.any(String),
        provider: 'stripe',
        kind: 'administrator_refund',
        status: 'pending',
      },
    ])

    await createTestMembership({
      user_id: fixture.target.id,
      stripe_subscription_id: `sub_replacement_${randomUUID()}`,
      provider_application_id: 'voucha-web',
      provider_environment: STRIPE_PROVIDER_ENVIRONMENT,
    })
    const replay = await request.post('/api/v1/memberships/refunds').send(body).expect(202)

    for (const response of [first, replay]) {
      expect(response.headers['retry-after']).toBe('300')
      expect(response.body).toEqual({ outcome: 'reconciling', retry_after_seconds: 300 })
    }
    expect(createRefund).toHaveBeenCalledOnce()
    expect(listInvoices).toHaveBeenCalledOnce()
    expect(await getTestMembershipRefunds(fixture.target.id)).toEqual([])
  })

  it('excludes a rejected attempt from capacity and deducts a recorded dashboard refund', async () => {
    const fixture = await seedRefundableMembership()
    vi.spyOn(stripeInvoices, 'listStripeSubscriptionInvoices').mockResolvedValue(
      fakeInvoiceList(fixture),
    )
    const create = vi
      .spyOn(stripeRefunds, 'createStripeRefund')
      .mockRejectedValueOnce(createTestStripeRefundInvalidRequest('amount_too_large'))
      .mockResolvedValueOnce(fakeStripeRefund(fixture, 'pending'))
    const request = createRequest()
    await request.authenticateAs(admin)
    const restore = overrideDynamicConfigFieldsForTest(membershipWorkConfig, {
      local_stripe_refund_issuances_per_charge: 1,
    })
    try {
      await request.post('/api/v1/memberships/refunds').send(refundRequest(fixture)).expect(202)
      await recordMembershipRefundEvent({
        membershipId: fixture.membership.id,
        membershipSourceId: fixture.membership.membership_source_id,
        userId: fixture.target.id,
        stripeRefundId: `re_${randomUUID()}`,
        stripeChargeId: fixture.chargeId,
        stripePaymentIntentId: null,
        amount: { amount: 400, currency: 'usd' },
        stripeEventId: `evt_${randomUUID()}`,
      })
      await request
        .post('/api/v1/memberships/refunds')
        .send({
          ...refundRequest(fixture),
          idempotency_key: randomUUID(),
        })
        .expect(202)
      expect(create).toHaveBeenLastCalledWith(expect.objectContaining({ amountMinorUnits: 600 }))
    } finally {
      restore()
    }
  })

  it('distinguishes a lost last slot after commit on submission and replay from a rejected claim', async () => {
    const fixture = await seedRefundableMembership()
    vi.spyOn(stripeInvoices, 'listStripeSubscriptionInvoices').mockResolvedValue(
      fakeInvoiceList(fixture),
    )
    const createRefund = vi
      .spyOn(stripeRefunds, 'createStripeRefund')
      .mockResolvedValue(fakeStripeRefund(fixture, 'succeeded'))
    const request = createRequest()
    await request.authenticateAs(admin)
    const body = refundRequest(fixture)
    const restore = overrideDynamicConfigFieldsForTest(membershipWorkConfig, {
      local_stripe_refund_issuances_per_charge: 1,
    })
    const reconcile = vi.spyOn(reconciliation, 'reconcileMembershipRefundOperation')
    const claim = claims.claimAdministratorRefundRequest
    // Run the competing operation in its own context, outside the API request.
    const claimed = Promise.withResolvers<Parameters<typeof claim>[0]>()
    const takeLastSlot = claimed.promise.then(async input => {
      const competitor = await claim({ ...input, idempotencyKey: randomUUID() })
      const lease = await leaseDueRefundReconciliation(competitor.id)
      if (!lease) throw new Error('Expected competing refund lease')
      return recordRefundReconciliationAttempt(lease, randomUUID())
    })
    vi.spyOn(claims, 'claimAdministratorRefundRequest').mockImplementationOnce(async input => {
      const committed = await claim(input)
      claimed.resolve(input)
      await takeLastSlot
      return committed
    })
    try {
      const first = await request.post('/api/v1/memberships/refunds').send(body).expect(409)
      expect(first.body.code).toBe('MEMBERSHIP_REFUND_PENDING_LIMIT_REACHED')
      const dispatch = reconcile.mock.calls[0]![0]
      // The limit already scheduled a backed-off retry, so only bring it forward.
      await makeRefundOperationDueForTest(dispatch.id)
      const replay = await request.post('/api/v1/memberships/refunds').send(body).expect(409)
      expect(replay.body.code).toBe('MEMBERSHIP_REFUND_PENDING_LIMIT_REACHED')
      expect(reconcile.mock.calls[1]![0].id).toBe(dispatch.id)
      const rejected = await request
        .post('/api/v1/memberships/refunds')
        .send({ ...body, idempotency_key: randomUUID() })
        .expect(409)
      expect(rejected.body.code).toBe('MEMBERSHIP_REFUND_LIMIT_REACHED')
      expect(createRefund).not.toHaveBeenCalled()
    } finally {
      restore()
    }
  })

  it('returns 409 when an idempotency key is replayed with a changed request', async () => {
    const fixture = await seedRefundableMembership()
    vi.spyOn(stripeInvoices, 'listStripeSubscriptionInvoices').mockResolvedValue(
      fakeInvoiceList(fixture),
    )
    const createRefund = vi
      .spyOn(stripeRefunds, 'createStripeRefund')
      .mockResolvedValue(fakeStripeRefund(fixture, 'pending'))
    const request = createRequest()
    await request.authenticateAs(admin)
    const body = refundRequest(fixture)

    await request.post('/api/v1/memberships/refunds').send(body).expect(202)
    const conflict = await request
      .post('/api/v1/memberships/refunds')
      .send({ ...body, reason: 'dispute' })
      .expect(409)

    expect(conflict.body).toMatchObject({
      message: 'Administrator refund idempotency key was reused for a different request',
    })
    expect(createRefund).toHaveBeenCalledOnce()
  })

  it.each(['', ' \t '])(
    'returns 400 for a blank invoice_id without calling Stripe or writing a refund',
    async invoiceId => {
      const fixture = await seedRefundableMembership()
      const listInvoices = vi
        .spyOn(stripeInvoices, 'listStripeSubscriptionInvoices')
        .mockResolvedValue(fakeInvoiceList(fixture))
      const createRefund = vi
        .spyOn(stripeRefunds, 'createStripeRefund')
        .mockResolvedValue(fakeStripeRefund(fixture, 'succeeded'))
      const request = createRequest()
      await request.authenticateAs(admin)

      const response = await request
        .post('/api/v1/memberships/refunds')
        .send({ ...refundRequest(fixture), invoice_id: invoiceId })
        .expect(400)

      expect(response.body.message).toBe('invoice_id must not be blank')
      expect(listInvoices).not.toHaveBeenCalled()
      expect(createRefund).not.toHaveBeenCalled()
      expect(await getTestMembershipRefunds(fixture.target.id)).toEqual([])
    },
  )
})

type RefundFixture = Awaited<ReturnType<typeof seedRefundableMembership>>

async function seedRefundableMembership() {
  const target = await createTestUser()
  const subscriptionId = `sub_refund_${randomUUID()}`
  const membership = await createTestMembership({
    user_id: target.id,
    stripe_subscription_id: subscriptionId,
    provider_application_id: 'voucha-web',
    provider_environment: STRIPE_PROVIDER_ENVIRONMENT,
  })
  return {
    target,
    membership,
    subscriptionId,
    chargeId: `ch_refund_${randomUUID()}`,
    invoiceId: `in_refund_${randomUUID()}`,
    refundId: `re_refund_${randomUUID()}`,
    idempotencyKey: randomUUID(),
  }
}

function refundRequest(fixture: RefundFixture) {
  return {
    user_id: fixture.target.id,
    charge_id: fixture.chargeId,
    invoice_id: fixture.invoiceId,
    reason: 'requested',
    idempotency_key: fixture.idempotencyKey,
  }
}

function fakeInvoiceList(fixture: RefundFixture) {
  return {
    data: [
      {
        status: 'paid',
        id: fixture.invoiceId,
        amount_paid: 1000,
        currency: 'usd',
        created: 1_700_000_000,
        description: null,
        payments: {
          data: [
            {
              amount_paid: 1000,
              payment: { type: 'charge', charge: fixture.chargeId },
            },
          ],
        },
      },
    ],
  } as never
}

function fakeStripeRefund(fixture: RefundFixture, status: 'pending' | 'succeeded') {
  return {
    id: fixture.refundId,
    charge: fixture.chargeId,
    payment_intent: null,
    amount: 1000,
    currency: 'usd',
    status,
  } as never
}
