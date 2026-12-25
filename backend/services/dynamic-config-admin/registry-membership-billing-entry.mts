import { membershipBillingControls } from '@services/memberships/purchase-controls'
import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'

export const membershipBillingRegistryEntry = defineDynamicConfigNamespace({
  namespace: 'membership-billing',
  label: 'Membership Billing',
  description:
    'Independent backend controls for each billing provider. Store notification webhooks accept either way.',
  config: membershipBillingControls,
  access: { update_roles: ['developer'] },
  fields: {
    stripe_enabled: { description: 'Allow new Stripe membership purchase intents.' },
    apple_app_store_enabled: {
      description:
        'Allow Apple App Store purchase intents and client verification. Turning it on also makes the Stripe overlap-reversal pipeline live: it reverses a purchase that lands on a member who already pays through Stripe.',
    },
    google_play_enabled: {
      description:
        'Allow Google Play purchase intents, client verification and scheduled source and acknowledgement recovery. Turning it on also makes the Stripe overlap-reversal pipeline live: it reverses a purchase that lands on a member who already pays through Stripe.',
    },
    microsoft_store_enabled: {
      description:
        'Allow Microsoft Store purchase intents, client verification and scheduled recovery, and service tickets. Turning it on also makes the Stripe overlap-reversal pipeline live: it reverses a purchase that lands on a member who already pays through Stripe.',
    },
  },
})
