import { featureFlagsConfig } from '@services/feature-flags/config'
import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'

export const featureFlagDynamicConfigRegistryEntries = [
  defineDynamicConfigNamespace({
    namespace: 'feature-flags',
    label: 'Feature Flags',
    description: 'Runtime feature toggles with optional browser-local overrides.',
    config: featureFlagsConfig,
    access: { update_roles: ['developer'] },
    fields: {
      memberships: {
        description:
          'Shows Stripe purchase controls on the web plans page together with membershipStripeBilling. Membership pages and purchase APIs stay available.',
      },
      membershipStripeBilling: {
        description:
          'Shows Stripe purchase controls on the web plans page together with memberships. New Stripe purchase intents use membership-billing.',
      },
      fediverse: {
        description:
          'Fediverse navigation, command-search tab, and PeerTube discovery affordances.',
      },
      privateMediaUploads: {
        description:
          'Allow creating and completing private audio and video uploads. Owners retain read and delete access when disabled.',
      },
      moderationTransparency: {
        description:
          'Paid moderation transparency: the read routes return released counts and the web links to them. Off answers 404; the daily release job runs either way.',
      },
      moderationQueueClaims: {
        description:
          'Moderation queue claims: the claim routes and MCP tools, claim details on queue reads, and the web buttons and badges.',
      },
      semanticOmnisearch: {
        description: 'Fill open post and news slots in signed-in omnisearch with semantic matches.',
      },
      reportIntegrityDetection: {
        description:
          'Checks new reports for mass-report campaigns, including the backfill. Staff report-integrity screens stay available either way.',
      },
    },
  }),
]
