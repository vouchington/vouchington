import type { NativeConsumerManifestEntry } from './types.mts'

/** Topic Experience search and sorting in vouchington-clients#1134. */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_82_EXPERIENCE_FILTERS = [
  'extracted.posts.postFilters.hot_0ec53894',
  'extracted.posts.postFilters.new_18fdd549',
  'extracted.posts.postFilters.searchByTextOrTopic_a76eda0f',
  'extracted.shared.listFilters.sortList_8d6c012f',
].map(key => ({
  key,
  consumers: ['dotnet', 'swift'] as const,
  pending: true,
})) satisfies readonly NativeConsumerManifestEntry[]
