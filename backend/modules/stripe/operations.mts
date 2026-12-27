import { parseStripeInvoicePaymentTarget, type StripeInvoicePaymentLike } from '@vouchington/stripe'
import * as stripeCheckout from './checkout.mts'
import * as stripeCustomers from './customers.mts'
import * as stripeIdentity from './identity.mts'
import { listStripeSubscriptionInvoices } from './invoices.mts'
import { createBillingPortalSession } from './portal.mts'
import type {
  CreateBillingPortalSessionPayload,
  CreateIdentityCheckoutSessionPayload,
  CreateMembershipCheckoutSessionPayload,
  ListSubscriptionInvoicesPayload,
  RetrieveIdentityVerificationSessionUrlPayload,
  StripeBillingPortalSessionResult,
  StripeCheckoutSessionResult,
  StripeCheckoutStatus,
  StripeInvoiceSummary,
} from './types.mts'

export * from './types.mts'

export async function createMembershipCheckoutSessionOperation(
  payload: CreateMembershipCheckoutSessionPayload,
): Promise<StripeCheckoutSessionResult> {
  const customer = await stripeCustomers.getOrCreateStripeCustomer(
    payload.userId,
    payload.email,
    undefined,
    payload.customerIdempotencyKey,
  )
  const session = await stripeCheckout.createCheckoutSession({
    customerId: customer.id,
    priceId: payload.priceId,
    successUrl: payload.successUrl,
    cancelUrl: payload.cancelUrl,
    metadata: { membership_purchase_intent_id: payload.purchaseIntentId },
    idempotencyKey: payload.checkoutIdempotencyKey,
  })
  return { id: session.id, url: session.url }
}

export async function getMembershipCheckoutStatusOperation(
  sessionId: string,
): Promise<StripeCheckoutStatus> {
  return (await stripeCheckout.retrieveCheckoutSession(sessionId))?.status ?? null
}

/**
 * Makes an open checkout unpayable and returns the status it ends in. Stripe refuses to expire a
 * checkout that was paid or already expired, so a refusal is settled by reading the checkout.
 */
export async function closeMembershipCheckoutOperation(
  sessionId: string,
): Promise<StripeCheckoutStatus> {
  try {
    return (await stripeCheckout.expireCheckoutSession(sessionId)).status
  } catch (err) {
    const status = await getMembershipCheckoutStatusOperation(sessionId)
    if (status === null || status === 'open') throw err
    return status
  }
}

export async function createIdentityCheckoutSessionOperation(
  payload: CreateIdentityCheckoutSessionPayload,
): Promise<StripeCheckoutSessionResult> {
  const customer = await stripeCustomers.getOrCreateStripeCustomer(
    payload.userId,
    payload.email,
    undefined,
    payload.customerIdempotencyKey,
  )
  const session = await stripeCheckout.createOneTimeCheckoutSession({
    customerId: customer.id,
    priceAmountMinorUnits: payload.priceAmountMinorUnits,
    currency: payload.currency,
    productName: payload.productName,
    successUrl: payload.successUrl,
    cancelUrl: payload.cancelUrl,
    metadata: payload.metadata,
    idempotencyKey: payload.checkoutIdempotencyKey,
  })
  return { id: session.id, url: session.url }
}

export async function createBillingPortalSessionOperation(
  payload: CreateBillingPortalSessionPayload,
): Promise<StripeBillingPortalSessionResult> {
  const session = await createBillingPortalSession(
    payload.customerId,
    payload.returnUrl,
    payload.idempotencyKey,
    payload.cancellationSubscriptionId,
  )
  return { url: session.url }
}

export function retrieveIdentityVerificationSessionUrlOperation(
  payload: RetrieveIdentityVerificationSessionUrlPayload,
): Promise<string | null> {
  return stripeIdentity.stripeRetrieveVerificationSessionUrl(payload.sessionId)
}

export async function listSubscriptionInvoicesOperation(
  payload: ListSubscriptionInvoicesPayload,
): Promise<StripeInvoiceSummary[]> {
  const invoices = await listStripeSubscriptionInvoices(payload.subscriptionId, {
    limit: payload.limit,
  })
  return invoices.data.map(invoice => {
    const payments = (invoice as InvoiceWithPayments).payments?.data ?? []
    return {
      id: invoice.id,
      status: invoice.status,
      amountPaid: invoice.amount_paid,
      currency: invoice.currency,
      created: invoice.created,
      description: invoice.description ?? null,
      payments: payments.map(({ amount_paid: amountPaid, payment }) => ({
        amountPaid,
        payment: parseStripeInvoicePaymentTarget(payment),
      })),
    }
  })
}

type InvoiceWithPayments = {
  payments?: {
    data: Array<{
      amount_paid: number
      payment?: StripeInvoicePaymentLike | null
    }>
  }
}
