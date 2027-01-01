import { DynamicConfig } from '@data-stores/valkey'

export const featureFlagsConfig = new DynamicConfig({
  key: 'feature-flags',
  fieldTypes: {
    semanticOmnisearch: 'boolean',
    memberships: 'boolean',
    membershipStripeBilling: 'boolean',
    fediverse: 'boolean',
    privateMediaUploads: 'boolean',
    moderationTransparency: 'boolean',
    moderationQueueClaims: 'boolean',
    reportIntegrityDetection: 'boolean',
  },
  defaultFields: {
    semanticOmnisearch: false,
    memberships: false,
    membershipStripeBilling: false,
    fediverse: false,
    privateMediaUploads: false,
    moderationTransparency: false,
    moderationQueueClaims: false,
    reportIntegrityDetection: false,
  },
})
