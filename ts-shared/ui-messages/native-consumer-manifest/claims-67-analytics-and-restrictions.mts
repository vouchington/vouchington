import type { NativeConsumerManifestEntry } from './types.mts'

export const NATIVE_CONSUMER_MANIFEST_CLAIMS_67_ANALYTICS_AND_RESTRICTIONS = [
  'moderation.restrictions.active',
  'moderation.restrictions.noPast',
  'moderation.restrictions.past',
  'native.landingPages.analyticsStillComputing',
  'shared.landingPageAnalytics.computing',
].map(key => ({
  key,
  consumers: ['dotnet', 'swift'],
  pending: true,
})) satisfies readonly NativeConsumerManifestEntry[]
