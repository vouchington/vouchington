import { membershipBillingControls } from '@services/memberships/purchase-controls'
import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'

export const membershipBillingRegistryEntry = defineDynamicConfigNamespace({
  namespace: 'membership-billing',
  label: 'Membership Billing',
  description:
    'Independent backend controls for each billing provider. Turning a store off blocks new purchases and client verification. Store notifications continue.',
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
        'Allow Google Play purchase intents and client verification. Turning it on also makes the Stripe overlap-reversal pipeline live: it reverses a purchase that lands on a member who already pays through Stripe.',
    },
    microsoft_store_enabled: {
      description:
        'Allow Microsoft Store purchase intents, client verification and service tickets. With credentials, the server renews valid keys for existing purchases even while off. Expired or rejected keys need client verification. Turning it on also makes the Stripe overlap-reversal pipeline live: it reverses a purchase that lands on a member who already pays through Stripe.',
    },
  },
})
