import { DynamicConfig } from '@data-stores/valkey'
import { createCodedError } from '@vouchington/sentry'
import { SERVICE_UNAVAILABLE } from '@modules/on-error/error-codes'
import type { MembershipPurchaseProvider } from './purchase-intent-launches.mts'

export const membershipBillingControls = new DynamicConfig({
  key: 'membership-billing',
  fieldTypes: {
    stripe_enabled: 'boolean',
    apple_app_store_enabled: 'boolean',
    google_play_enabled: 'boolean',
    microsoft_store_enabled: 'boolean',
  },
  defaultFields: {
    stripe_enabled: false,
    apple_app_store_enabled: false,
    google_play_enabled: false,
    microsoft_store_enabled: false,
  },
})

const PROVIDER_CONTROL = {
  stripe: 'stripe_enabled',
  apple_app_store: 'apple_app_store_enabled',
  google_play: 'google_play_enabled',
  microsoft_store: 'microsoft_store_enabled',
} as const

export function isMembershipPurchaseEnabled(provider: MembershipPurchaseProvider): boolean {
  const fields = {
    ...membershipBillingControls.defaultFields,
    ...membershipBillingControls.getFields(),
  }
  return fields[PROVIDER_CONTROL[provider]] === true
}

export type StoreBillingProvider = Exclude<MembershipPurchaseProvider, 'stripe'>

/**
 * A store's switch gates new purchase intents, client verification, its scheduled source and
 * acknowledgement recovery and, for Microsoft, the service-ticket route. Store notification webhooks
 * keep verifying, storing and answering 2xx: stores stop retrying after a bounded time, so a refused
 * refund or renewal would be lost. The sweeps that re-queue a stored notification, and the Google
 * signing-key refresh those webhooks depend on, run whatever the switch says.
 */
export async function isStoreBillingEnabled(provider: StoreBillingProvider): Promise<boolean> {
  await membershipBillingControls.waitForInitialization()
  return isMembershipPurchaseEnabled(provider)
}

export async function assertStoreBillingEnabled(provider: StoreBillingProvider): Promise<void> {
  if (!(await isStoreBillingEnabled(provider)))
    throw createCodedError(503, 'Billing for this store is disabled.', SERVICE_UNAVAILABLE)
}
