import type { NativeConsumerManifestEntry } from './types.mts'

export const NATIVE_CONSUMER_MANIFEST_CLAIMS_78_MEMBERSHIP_NOTICES = [
  'notifications.kind.membership_duplicate_cancelled.body',
  'notifications.kind.membership_duplicate_cancelled.title',
].map(key => ({
  key,
  consumers: ['dotnet', 'swift'],
  pending: true,
})) satisfies readonly NativeConsumerManifestEntry[]
