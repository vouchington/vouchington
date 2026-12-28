import Stripe from 'stripe'
import {
  buildRefundParams,
  buildRefundListParams,
  parseStripePage,
  trackStripeRequestRejection,
} from '@vouchington/stripe'
import { getStripeClient } from './client.mts'

const STRIPE_REFUND_PAGE_LIMIT = 100
const REFUND_CREATE_TIMEOUT_MS = 10_000
const REFUND_CREATE_RETRIES = 2
/** The SDK never waits longer than this between two attempts. */
const STRIPE_MAX_RETRY_DELAY_MS = 5_000

/** The longest one `createStripeRefund` call can take, retries and the waits between them included. */
export const STRIPE_REFUND_CREATE_MAX_MS =
  (REFUND_CREATE_RETRIES + 1) * REFUND_CREATE_TIMEOUT_MS +
  REFUND_CREATE_RETRIES * STRIPE_MAX_RETRY_DELAY_MS

export interface StripeRefundPage {
  refunds: Stripe.Refund[]
  hasMore: boolean
  nextCursor: string | undefined
}

/* no-mistakes: integration=stripe */
export function createStripeRefund(
  options: {
    chargeId?: string
    paymentIntentId?: string
    amountMinorUnits?: number
    idempotencyKey: string
    metadata?: Record<string, string>
  },
  stripe = getStripeClient(),
): Promise<Stripe.Response<Stripe.Refund>> {
  return trackStripeRequestRejection(
    {
      stripe,
      method: 'POST',
      path: '/v1/refunds',
      idempotencyKey: options.idempotencyKey,
    },
    () =>
      stripe.refunds.create(buildRefundParams(options), {
        idempotencyKey: options.idempotencyKey,
        timeout: REFUND_CREATE_TIMEOUT_MS,
        maxNetworkRetries: REFUND_CREATE_RETRIES,
      }),
  )
}

/* no-mistakes: integration=stripe */
export function getStripeRefund(refundId: string): Promise<Stripe.Response<Stripe.Refund>> {
  return getStripeClient().refunds.retrieve(refundId)
}

/* no-mistakes: integration=stripe */
export function listStripeRefundsForCharge(
  chargeId: string,
): Promise<Stripe.Response<Stripe.ApiList<Stripe.Refund>>> {
  const stripe = getStripeClient()
  return stripe.refunds.list({ charge: chargeId })
}

/* no-mistakes: integration=stripe */
export async function listStripeRefundsForPaymentPage(options: {
  chargeId: string | null
  paymentIntentId: string | null
  startingAfter?: string
}): Promise<StripeRefundPage> {
  const page = await getStripeClient().refunds.list(
    buildRefundListParams({ ...options, limit: STRIPE_REFUND_PAGE_LIMIT }),
  )
  const parsed = parseStripePage(page, options.startingAfter, 'refund')
  return { refunds: parsed.items, hasMore: parsed.hasMore, nextCursor: parsed.nextCursor }
}

/** Only applies to POST /v1/refunds, where the maximum is the unrefunded balance. */
export function getRefundBalanceRejection(error: unknown) {
  if (!(error instanceof Stripe.errors.StripeInvalidRequestError) || error.statusCode !== 400)
    return null
  return error.code === 'charge_already_refunded' || error.code === 'amount_too_large'
    ? error.code
    : null
}
