import { createTestStripeRefundRejection } from '@voucha/test-helpers/stripe-refund-rejection'
import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createTestMembership,
  createTestRetentionWindow,
  createTestUser,
  softDeleteUserAt,
} from '@voucha/test-helpers'
import { getMembershipHistory } from '../history.mts'
import * as stripeRefunds from '@modules/stripe/refunds'
import * as stripeSubscriptions from '@modules/stripe/subscriptions'
import * as ledger from './ledger.mts'
import {
  ageRefundReconciliationLeaseForTest,
  getRefundOperationRetryStateForTest,
  isFinalPurgeEligibleForTest,
} from '../../../test-helpers/entities/membership-refund-reconciliation-state.mts'
import {
  claimAdministratorRefundRequest,
  closeAdministratorRefundOperation,
  completeRefundReconciliation,
  leaseDueRefundReconciliation,
  reconcileMembershipRefundOperation,
  scheduleRefundReconciliationRetry,
} from './index.mts'
import { membershipOperationClosedByAdministrator } from '@voucha/test-helpers/payment-ledger-retention'
import { handleRefundProviderOutcome } from './retry-policy.mts'

describe('closing an administrator refund that was resolved elsewhere', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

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
    // Fiscal retention reads this marker; a closed refund has no receipt to prove it settled.
    await expect(membershipOperationClosedByAdministrator(operation.id)).resolves.toBe(true)
    const { results } = await getMembershipHistory(membershipUserId)
    expect(results).toContainEqual(
      expect.objectContaining({
        changed_by_id: administratorId,
        note: expect.stringContaining('lost_dispute'),
      }),
    )
    await expect(
      closeAdministratorRefundOperation({
        operationId: operation.id,
        closedById: administratorId,
        reason: 'lost_dispute',
      }),
    ).rejects.toMatchObject({ status: 409 })
  })

  it.each([
    ['charge_already_refunded', false],
    ['amount_too_large', false],
    ['amount_too_large', true],
  ] as const)(
    'stops on %s and guards purge until close (prior unknown dispatch: %s)',
    async (code, priorUnknownExecution) => {
      const { operation, administratorId, membershipUserId } = await claim()
      const lease = await leaseDueRefundReconciliation(operation.id)
      if (!lease) throw new Error('Expected administrator reconciliation lease')
      vi.spyOn(stripeRefunds, 'createStripeRefund').mockRejectedValue(
        await createTestStripeRefundRejection({ code, priorUnknownExecution }),
      )
      const output = vi.spyOn(process.stdout, 'write')
      await reconcileMembershipRefundOperation(lease)
      expect(output).toHaveBeenCalledWith(expect.stringContaining(operation.id))
      const attempt = await ledger.getLatestRefundReconciliationAttempt(operation.id)
      expect(attempt?.rejectedAt).toBeDefined()
      expect(attempt?.rejectedAt === null).toBe(priorUnknownExecution)
      await expect(getRefundOperationRetryStateForTest(operation.id)).resolves.toEqual({
        due: null,
        failed: true,
        leased: false,
      })
      const window = createTestRetentionWindow()
      await softDeleteUserAt(membershipUserId, window.firstEligibleDate)
      const eligible = () => isFinalPurgeEligibleForTest(membershipUserId, window.upperBoundDate)
      await expect(eligible()).resolves.toBe(false)
      await closeAdministratorRefundOperation({
        operationId: operation.id,
        closedById: administratorId,
        reason: 'refunded_outside_app',
      })
      await expect(eligible()).resolves.toBe(true)
    },
  )

  it('lets a deleted account be purged once the operation is closed', async () => {
    const window = createTestRetentionWindow()
    const { operation, administratorId, membershipUserId } = await claim()
    await softDeleteUserAt(membershipUserId, window.firstEligibleDate)
    const eligible = () => isFinalPurgeEligibleForTest(membershipUserId, window.upperBoundDate)
    await expect(eligible()).resolves.toBe(false)

    await closeAdministratorRefundOperation({
      operationId: operation.id,
      closedById: administratorId,
      reason: 'refunded_outside_app',
    })

    await expect(eligible()).resolves.toBe(true)
  })

  it('refuses while an attempt holds the operation, so it cannot race a provider call', async () => {
    const { operation, administratorId } = await claim()
    const lease = await leaseDueRefundReconciliation(operation.id)
    if (!lease) throw new Error('Expected administrator reconciliation lease')
    const close = () =>
      closeAdministratorRefundOperation({
        operationId: operation.id,
        closedById: administratorId,
        reason: 'paid_by_other_means',
      })

    await expect(close()).rejects.toMatchObject({ status: 409 })
  })

  it('tolerates the late writes of an attempt whose lease had expired', async () => {
    const { operation, administratorId } = await claim()
    const lease = await leaseDueRefundReconciliation(operation.id)
    if (!lease) throw new Error('Expected administrator reconciliation lease')
    await ageRefundReconciliationLeaseForTest(operation.id)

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

  it.each(['createStripeRefund', 'cancelStripeSubscriptionImmediately'] as const)(
    'stops a run that outlived its lease before %s once the operation is closed',
    async call => {
      // Only the run's lease clock is faked; the database keeps real time.
      vi.useFakeTimers({ toFake: ['performance'] })
      const { operation, administratorId } = await claim({ cancel: true })
      const lease = await leaseDueRefundReconciliation(operation.id)
      if (!lease) throw new Error('Expected administrator reconciliation lease')
      const closeAfterExpiry = async () => {
        await ageRefundReconciliationLeaseForTest(operation.id)
        // The run times its own lease, so move its clock past it too.
        vi.advanceTimersByTime(6 * 60 * 1000)
        await closeAdministratorRefundOperation({
          operationId: operation.id,
          closedById: administratorId,
          reason: 'paid_by_other_means',
        })
      }
      const record = ledger.recordRefundReconciliationAttempt
      vi.spyOn(ledger, 'recordRefundReconciliationAttempt').mockImplementation(async (...args) => {
        const attempt = await record(...args)
        if (call === 'createStripeRefund') await closeAfterExpiry()
        return attempt
      })
      const create = vi.spyOn(stripeRefunds, 'createStripeRefund').mockImplementation(async () => {
        await closeAfterExpiry()
        return {
          amount: 100,
          charge: null,
          currency: 'usd',
          id: `re_late_${randomUUID()}`,
          payment_intent: null,
          status: 'succeeded',
        } as never
      })
      const cancel = vi.spyOn(stripeSubscriptions, 'cancelStripeSubscriptionImmediately')

      await expect(reconcileMembershipRefundOperation(lease)).resolves.toBeUndefined()

      expect(cancel).not.toHaveBeenCalled()
      expect(create).toHaveBeenCalledTimes(call === 'createStripeRefund' ? 0 : 1)
    },
  )

  it('does not start a refund call that could outlast the lease', async () => {
    vi.useFakeTimers({ toFake: ['performance'] })
    const { operation } = await claim()
    const lease = await leaseDueRefundReconciliation(operation.id)
    if (!lease) throw new Error('Expected administrator reconciliation lease')
    const create = vi.spyOn(stripeRefunds, 'createStripeRefund')
    const record = ledger.recordRefundReconciliationAttempt
    vi.spyOn(ledger, 'recordRefundReconciliationAttempt').mockImplementationOnce(
      async (...args) => {
        const attempt = await record(...args)
        // Under the five-minute lease, but with less left than the longest create call.
        vi.advanceTimersByTime(5 * 60 * 1000 - stripeRefunds.STRIPE_REFUND_CREATE_MAX_MS + 1000)
        return attempt
      },
    )

    await reconcileMembershipRefundOperation(lease)

    expect(create).not.toHaveBeenCalled()
  })

  it('lets a run finish quietly when the operation was closed while it read the provider', async () => {
    const { operation, administratorId } = await claim()
    const first = await leaseDueRefundReconciliation(operation.id)
    if (!first) throw new Error('Expected administrator reconciliation lease')
    const attempt = await ledger.recordRefundReconciliationAttempt(first, `late-${randomUUID()}`)
    await ledger.enrichRefundReconciliationAttemptProviderRefund(attempt.id, `re_${randomUUID()}`)
    vi.spyOn(stripeRefunds, 'getStripeRefund').mockImplementation(async id => {
      await ageRefundReconciliationLeaseForTest(operation.id)
      await closeAdministratorRefundOperation({
        operationId: operation.id,
        closedById: administratorId,
        reason: 'lost_dispute',
      })
      return { id, status: 'failed' } as never
    })

    await expect(reconcileMembershipRefundOperation(first)).resolves.toBeUndefined()
  })

  it('records that a requested cancellation was not confirmed', async () => {
    const { operation, administratorId, membershipUserId } = await claim({ cancel: true })

    await closeAdministratorRefundOperation({
      operationId: operation.id,
      closedById: administratorId,
      reason: 'refunded_outside_app',
    })

    const { results } = await getMembershipHistory(membershipUserId)
    expect(results).toContainEqual(
      expect.objectContaining({
        note: expect.stringContaining('cancellation was not confirmed'),
      }),
    )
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

  async function claim({ cancel = false } = {}) {
    const administrator = await createTestUser({ administrator: true })
    const user = await createTestUser()
    const membership = await createTestMembership({
      user_id: user.id,
      stripe_subscription_id: `sub_close_${randomUUID()}`,
    })
    const operation = await claimAdministratorRefundRequest({
      amount: { amount: 100, currency: 'usd' },
      cancelRequested: cancel,
      idempotencyKey: randomUUID(),
      issuedById: administrator.id,
      membershipId: membership.id,
      note: null,
      periodEndsAt: null,
      periodStartedAt: null,
      providerPaymentReference: `ch_${randomUUID()}`,
      providerSubscriptionReference: cancel ? `sub_close_${randomUUID()}` : null,
      reason: 'requested',
      requestFingerprint: 'a'.repeat(64),
    })
    return { operation, administratorId: administrator.id, membershipUserId: user.id }
  }
})
