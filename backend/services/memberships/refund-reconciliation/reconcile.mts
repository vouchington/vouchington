import { recordRefundRequestRejection } from '../refund-request-rejection.mts'
import * as stripeRefunds from '@modules/stripe/refunds'
import { isCurrencyCode } from '@ts-shared/money'
import {
  enrichRefundReconciliationAttemptProviderRefund,
  getLatestRefundReconciliationAttempt,
  recordRefundReconciliationAttempt,
} from './ledger.mts'
import type { RefundReconciliationDispatch } from './types.mts'
import { needsRefundMetadataDiscovery } from './context.mts'
import { discoverRefundByOperationMetadata } from './metadata-discovery.mts'
import { administratorRefundPolicy } from './administrator-policy.mts'
import {
  getClaimedRefundReconciliationLease,
  type ClaimedRefundReconciliationLease,
} from './claimed-lease.mts'
import {
  callRefundProvider,
  RefundProviderOperationError,
  unwrapRefundProviderOperationError,
} from './provider-operations.mts'
import { handleRefundProviderOutcome, stopRefundReconciliation } from './retry-policy.mts'
import type { RefundReconciliationPolicy } from './reconcile-types.mts'

export async function reconcileMembershipRefundOperation(
  dispatch: RefundReconciliationDispatch,
): Promise<void> {
  const lease = await getClaimedRefundReconciliationLease(dispatch)
  if (!lease) return
  await reconcileLeasedRefundOperation(lease, administratorRefundPolicy)
}

async function reconcileLeasedRefundOperation<Context>(
  lease: ClaimedRefundReconciliationLease,
  policy: RefundReconciliationPolicy<Context>,
): Promise<void> {
  try {
    await reconcileLeasedRefundOperationProviderWork(lease, policy)
  } catch (err) {
    if (err instanceof RefundProviderOperationError) {
      await handleRefundProviderOutcome(lease, err.message)
      return
    }
    // A failure that repeats, such as the per-charge refund limit, must still back off and alert.
    // The operation may already be complete, for example after an administrator closed it.
    if (!(await handleRefundProviderOutcome(lease, failureMessageOf(err)))) return
    throw unwrapRefundProviderOperationError(err)
  }
}

function failureMessageOf(err: unknown): string {
  // The ledger column holds 1 to 2000 characters.
  return (err instanceof Error && err.message.slice(0, 2000)) || 'Refund reconciliation failed'
}

async function reconcileLeasedRefundOperationProviderWork<Context>(
  lease: ClaimedRefundReconciliationLease,
  policy: RefundReconciliationPolicy<Context>,
): Promise<void> {
  const context = await policy.getContext(lease.id)
  if (!context) return
  let attempt = await getLatestRefundReconciliationAttempt(lease.id)
  if (attempt?.rejectedAt) attempt = null
  let refund = attempt?.providerRefundId
    ? await callRefundProvider('retrieve', () =>
        stripeRefunds.getStripeRefund(attempt!.providerRefundId!),
      )
    : null
  if (!refund && attempt && (await needsRefundMetadataDiscovery(lease.id))) {
    const discovery = await discoverRefundByOperationMetadata(
      attempt,
      lease.leaseToken,
      policy.lookup(context),
      async options => {
        const page = await callRefundProvider('list', () =>
          stripeRefunds.listStripeRefundsForPaymentPage(options),
        )
        return { ...page, nextCursor: page.nextCursor ?? null }
      },
    )
    if (discovery.outcome === 'pending') {
      await handleRefundProviderOutcome(
        lease,
        'Stripe refund metadata discovery page budget was exhausted',
      )
      return
    }
    if (discovery.outcome === 'not_found') attempt = null
    refund =
      discovery.outcome === 'found'
        ? await callRefundProvider('retrieve', () =>
            stripeRefunds.getStripeRefund(discovery.refund.id),
          )
        : null
  }
  if (refund && attempt && !attempt.providerRefundId)
    attempt = await enrichRefundReconciliationAttemptProviderRefund(attempt.id, refund.id)

  if (refund && refund.status !== 'failed' && refund.status !== 'canceled') {
    await reconcileObservedRefund(lease, context, attempt!, refund, policy)
    return
  }

  if (!attempt || refund) {
    const key = policy.providerIdempotencyKey(lease, refund)
    attempt = await recordRefundReconciliationAttempt(lease, key)
    refund = null
  } else if (!refund) {
    attempt = await recordRefundReconciliationAttempt(lease, attempt.providerIdempotencyKey)
  }
  if (!refund) {
    // The call must end while the lease still blocks a close, or a closed refund could be paid.
    if (!lease.hasLeaseTimeLeft(stripeRefunds.STRIPE_REFUND_CREATE_MAX_MS)) return
    refund = await callRefundProvider('create', async () => {
      try {
        return await stripeRefunds.createStripeRefund({
          ...policy.createLookup(context),
          amountMinorUnits: attempt.amount.amount,
          idempotencyKey: attempt.providerIdempotencyKey,
          metadata: {
            membership_refund_operation_id: lease.id,
            membership_refund_attempt_id: attempt.providerRequestOriginalAttemptId ?? attempt.id,
          },
        })
      } catch (err) {
        const rejection = stripeRefunds.getRefundBalanceRejection(err)
        if (rejection) {
          await stopRefundReconciliation(lease, attempt.id, rejection)
          return null
        }
        await recordRefundRequestRejection(attempt.id, err)
        throw err
      }
    })
    if (!refund) return
  }
  if (!attempt.providerRefundId)
    await enrichRefundReconciliationAttemptProviderRefund(attempt.id, refund.id)
  await reconcileObservedRefund(lease, context, attempt, refund, policy)
}

async function reconcileObservedRefund<Context>(
  lease: ClaimedRefundReconciliationLease,
  context: Context,
  _attempt: { id: string },
  refund: {
    id: string
    amount: number
    currency: string
    status: string | null
    charge: string | { id: string } | null
    payment_intent: string | { id: string } | null
  },
  policy: RefundReconciliationPolicy<Context>,
): Promise<void> {
  if (refund.status === 'failed' || refund.status === 'canceled') {
    await handleRefundProviderOutcome(lease, `Stripe refund is ${refund.status}`)
    return
  }
  if (refund.status !== 'succeeded') {
    await handleRefundProviderOutcome(lease, `Stripe refund is ${refund.status ?? 'pending'}`)
    return
  }
  if (
    refund.amount !== lease.amount.amount ||
    refund.currency !== lease.amount.currency ||
    !isCurrencyCode(refund.currency)
  ) {
    await handleRefundProviderOutcome(
      lease,
      'Stripe refund amount or currency does not match the immutable request',
    )
    return
  }
  const completion = await policy.complete(lease, context, refund)
  if (completion === 'pending')
    await handleRefundProviderOutcome(
      lease,
      'Stripe refund succeeded but membership cancellation is pending',
    )
}
