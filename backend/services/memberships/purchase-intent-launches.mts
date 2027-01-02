import { createHash } from 'node:crypto'
import { createCodedError } from '@vouchington/sentry'
import { CONFLICT, IDEMPOTENCY_KEY_REUSED } from '@modules/on-error/error-codes'
import type { MembershipPlanSlug } from './types.mts'

export type MembershipPurchaseProvider =
  | 'stripe'
  | 'apple_app_store'
  | 'google_play'
  | 'microsoft_store'

type MembershipPurchaseLaunch =
  | { kind: 'stripe_checkout'; checkout_url: string }
  | { kind: 'apple_app_store'; product_id: string; app_account_token: string }
  | {
      kind: 'google_play'
      product_id: string
      base_plan_id: string | null
      offer_id: string | null
      replacement_mode: 'with_time_proration' | 'deferred' | null
      previous_product_id: string | null
      obfuscated_account_id: string
    }
  | { kind: 'microsoft_store'; product_id: string; sku_id: string | null }

export type MembershipPurchaseIntent = {
  id: string
  provider: MembershipPurchaseProvider
  product_id: string
  launch: MembershipPurchaseLaunch
  replayed: boolean
}

export type PurchaseIntentRow = {
  id: string
  user_id: string
  idempotency_key: string
  request_fingerprint: string
  membership_product_id: string
  provider: MembershipPurchaseProvider
  environment: 'test' | 'production'
  application_id: string
  provider_product_id: string
  base_plan_id: string | null
  offer_id: string | null
  sku_id: string | null
  plan: MembershipPlanSlug
  replacement_mode: 'with_time_proration' | 'deferred' | null
  previous_product_id: string | null
  provider_checkout_id: string | null
  provider_checkout_url: string | null
  launched_at: Date | null
  failed_at: Date | null
  failure_code: string | null
  on_sale: boolean
  expires_at: Date
  expired_at: Date | null
}

export class MembershipPurchaseIneligibleError extends Error {
  readonly status = 409
  readonly code = CONFLICT
  readonly provider: MembershipPurchaseProvider | null
  readonly eligibleAt: Date | null

  override readonly name: string = 'MembershipPurchaseIneligibleError'

  constructor(provider: MembershipPurchaseProvider | null, eligibleAt: Date | null) {
    super('Membership purchase is not eligible.')
    this.provider = provider
    this.eligibleAt = eligibleAt
  }
}

export function createMembershipPurchaseIntentFingerprint(
  provider: MembershipPurchaseProvider,
  productId: string,
): string {
  return createHash('sha256')
    .update(JSON.stringify({ product_id: productId, provider }))
    .digest('hex')
}

export function toPurchaseIntent(
  row: PurchaseIntentRow,
  replayed: boolean,
): MembershipPurchaseIntent {
  const launch =
    row.provider === 'stripe'
      ? row.provider_checkout_url
        ? ({ kind: 'stripe_checkout', checkout_url: row.provider_checkout_url } as const)
        : null
      : getNativeMembershipLaunch(row)
  if (!launch) throw new Error('Launched Stripe purchase intent has no Checkout URL')
  return {
    id: row.id,
    provider: row.provider,
    product_id: row.membership_product_id,
    launch,
    replayed,
  }
}

export function assertMatchingPurchaseIntent(row: PurchaseIntentRow, fingerprint: string): void {
  if (row.request_fingerprint !== fingerprint)
    throw createCodedError(
      409,
      'This idempotency key was already used for a different purchase.',
      IDEMPOTENCY_KEY_REUSED,
    )
  if (row.failed_at !== null || row.expired_at !== null)
    throw createCodedError(409, 'Membership purchase is not eligible.', CONFLICT)
}

function getNativeMembershipLaunch(
  row: Pick<
    PurchaseIntentRow,
    | 'id'
    | 'user_id'
    | 'provider'
    | 'provider_product_id'
    | 'base_plan_id'
    | 'offer_id'
    | 'sku_id'
    | 'replacement_mode'
    | 'previous_product_id'
  >,
): Exclude<MembershipPurchaseLaunch, { kind: 'stripe_checkout' }> {
  switch (row.provider) {
    case 'apple_app_store':
      return { kind: row.provider, product_id: row.provider_product_id, app_account_token: row.id }
    case 'google_play':
      return {
        kind: row.provider,
        product_id: row.provider_product_id,
        base_plan_id: row.base_plan_id,
        offer_id: row.offer_id,
        replacement_mode: row.replacement_mode,
        previous_product_id: row.previous_product_id,
        obfuscated_account_id: createHash('sha256').update(row.user_id).digest('hex'),
      }
    case 'microsoft_store':
      return { kind: row.provider, product_id: row.provider_product_id, sku_id: row.sku_id }
    case 'stripe':
      throw new Error('Stripe purchase intents do not use a native launch payload')
  }
}

export function getMembershipManagementDestination(provider: MembershipPurchaseProvider) {
  const destinations = {
    stripe: 'billing_portal',
    apple_app_store: 'apple_subscriptions',
    google_play: 'google_play_subscriptions',
    microsoft_store: 'microsoft_services_subscriptions',
  } as const satisfies Record<MembershipPurchaseProvider, string>
  return destinations[provider]
}
