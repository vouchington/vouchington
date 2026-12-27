import type { NativeConsumerManifestEntry } from './types.mts'

/** Search groups for vouchington-clients#1104. */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_82_OMNISEARCH = [
  'shared.commandSearch.groups.lists',
  'shared.commandSearch.groups.people',
  'shared.commandSearch.groups.sources',
].map(key => ({
  key,
  consumers: ['dotnet', 'swift'],
  pending: true,
})) satisfies readonly NativeConsumerManifestEntry[]
