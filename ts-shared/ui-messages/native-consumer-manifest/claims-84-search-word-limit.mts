import type { NativeConsumerManifestEntry } from './types.mts'

export const NATIVE_CONSUMER_MANIFEST_CLAIMS_84_SEARCH_WORD_LIMIT = [
  { key: 'shared.searchWordLimit', consumers: ['dotnet', 'swift'], pending: true },
] as const satisfies readonly NativeConsumerManifestEntry[]
