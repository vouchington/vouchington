import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { beginTransaction } from '@data-stores/psql'
import {
  createTestMembership,
  createTestRetentionWindow,
  createTestUser,
  softDeleteUserAt,
} from '@voucha/test-helpers'
import { isEligibleSoftDeletedUserForFinalPurge } from '../../data-retention/cleanup-soft-deleted-user.mts'
import { getMembershipHistory } from '../history.mts'
import * as stripeRefunds from '@modules/stripe/refunds'
import { getRefundOperationRetryStateForTest } from '../../../test-helpers/entities/membership-refund-reconciliation-state.mts'
import {
  claimAdministratorRefundRequest,
  closeAdministratorRefundOperation,
  completeRefundReconciliation,
  leaseDueRefundReconciliation,
  scheduleRefundReconciliationRetry,
} from './index.mts'
import { handleRefundProviderOutcome } from './retry-policy.mts'

describe('closing an administrator refund that was resolved elsewhere', () => {
  afterEach(() => vi.restoreAllMocks())

  it('completes it, records who and why, and makes no further provider call', async () => {
    const { operation, administratorId, membershipUserId } = await claim()
    const create = vi.spyOn(stripeRefunds, 'createStripeRefund')

    await closeAdministratorRefundOperation({
      operationId: operation.id,
      closedById: administratorId,
      reason: 'lost_dispute',
    })

    await expect(leaseDueRefundReconciliation(operation.id)).resolves.toBeNull()
    expect(create).not.toHaveBeenCalled()
    expect(JSON.stringify(await getMembershipHistory(membershipUserId))).toContain('lost_dispute')
    await expect(
      closeAdministratorRefundOperation({
        operationId: operation.id,
        closedById: administratorId,
        reason: 'lost_dispute',
      }),
    ).rejects.toMatchObject({ status: 409 })
  })

  it('lets a deleted account be purged once the operation is closed', async () => {
    const window = createTestRetentionWindow()
    const { operation, administratorId, membershipUserId } = await claim()
    await softDeleteUserAt(membershipUserId, window.firstEligibleDate)
    const eligible = async () => {
      await using transaction = await beginTransaction()
      return await isEligibleSoftDeletedUserForFinalPurge(
        transaction,
        membershipUserId,
        window.upperBoundDate,
      )
    }
    await expect(eligible()).resolves.toBe(false)

    await closeAdministratorRefundOperation({
      operationId: operation.id,
      closedById: administratorId,
      reason: 'refunded_outside_app',
    })

    await expect(eligible()).resolves.toBe(true)
  })

  it('wins quietly against an attempt that is still in flight', async () => {
    const { operation, administratorId } = await claim()
    const lease = await leaseDueRefundReconciliation(operation.id)
    if (!lease) throw new Error('Expected administrator reconciliation lease')

    await closeAdministratorRefundOperation({
      operationId: operation.id,
      closedById: administratorId,
      reason: 'paid_by_other_means',
    })

    await expect(scheduleRefundReconciliationRetry(lease, new Date(), 'late')).resolves.toBe(false)
    await expect(completeRefundReconciliation(lease)).resolves.toBeUndefined()
    // Completion retired the work item, so nothing will dispatch this operation again.
    await expect(getRefundOperationRetryStateForTest(operation.id)).resolves.toBeUndefined()
  })

  it('raises the metric once an operation has failed more than the configured number', async () => {
    const write = vi.spyOn(process.stdout, 'write')
    const alertsFor = (operationId: string) =>
      write.mock.calls.filter(([chunk]) => String(chunk).includes(operationId))

    for (const [attemptOrdinal, expected] of [
      [10, 0],
      [11, 1],
    ] as const) {
      const { operation } = await claim()
      const lease = await leaseDueRefundReconciliation(operation.id)
      if (!lease) throw new Error('Expected administrator reconciliation lease')
      await handleRefundProviderOutcome({ ...lease, attemptOrdinal }, 'Stripe refund is failed')
      expect(alertsFor(operation.id)).toHaveLength(expected)
    }
  })

  async function claim() {
    const administrator = await createTestUser({ administrator: true })
    const user = await createTestUser()
    const membership = await createTestMembership({
      user_id: user.id,
      stripe_subscription_id: `sub_close_${randomUUID()}`,
    })
    const operation = await claimAdministratorRefundRequest({
      amount: { amount: 100, currency: 'usd' },
      cancelRequested: false,
      idempotencyKey: randomUUID(),
      issuedById: administrator.id,
      membershipId: membership.id,
      note: null,
      periodEndsAt: null,
      periodStartedAt: null,
      providerPaymentReference: `ch_${randomUUID()}`,
      providerSubscriptionReference: null,
      reason: 'requested',
      requestFingerprint: 'a'.repeat(64),
    })
    return { operation, administratorId: administrator.id, membershipUserId: user.id }
  }
})
