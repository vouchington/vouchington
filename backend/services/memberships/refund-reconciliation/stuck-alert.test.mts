import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as stripeRefunds from '@modules/stripe/refunds'
import { createTestAdministratorRefundRequest } from '@voucha/test-helpers/membership-administrator-refund-request'
import { makeRefundOperationDueForTest } from '../../../test-helpers/entities/membership-refund-reconciliation-state.mts'
import { membershipAdditionalWorkDefaults } from '../work-limits.mts'
import {
  claimAdministratorRefundRequest,
  leaseDueRefundReconciliation,
  reconcileMembershipRefundOperation,
} from './index.mts'

describe('the stuck refund alert', () => {
  afterEach(() => vi.restoreAllMocks())

  it('is raised when Stripe keeps failing a refund until the per-charge limit', async () => {
    const operation = await claimAdministratorRefundRequest(
      await createTestAdministratorRefundRequest({ cancelRequested: false }),
    )
    const failed = (id: string) =>
      ({
        amount: 700,
        charge: null,
        currency: 'usd',
        id,
        payment_intent: null,
        status: 'failed',
      }) as never
    vi.spyOn(stripeRefunds, 'createStripeRefund').mockImplementation(async () =>
      failed(`re_stuck_${randomUUID()}`),
    )
    vi.spyOn(stripeRefunds, 'getStripeRefund').mockImplementation(async id => failed(id))
    const write = vi.spyOn(process.stdout, 'write')
    const alerts = () =>
      write.mock.calls.filter(([chunk]) => String(chunk).includes(operation.id)).length
    const run = async () => {
      await makeRefundOperationDueForTest(operation.id)
      const lease = await leaseDueRefundReconciliation(operation.id)
      if (!lease) throw new Error('Expected administrator reconciliation lease')
      await reconcileMembershipRefundOperation(lease)
    }

    const limit = membershipAdditionalWorkDefaults.local_stripe_refund_issuances_per_charge
    for (let attempt = 0; attempt < limit; attempt++) await run()
    expect(alerts()).toBe(0)

    await expect(run()).rejects.toMatchObject({ code: 'MEMBERSHIP_REFUND_LIMIT_REACHED' })
    expect(alerts()).toBe(1)
  })
})
