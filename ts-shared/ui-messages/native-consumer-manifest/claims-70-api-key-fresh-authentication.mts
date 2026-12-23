import type { NativeConsumerManifestEntry } from './types.mts'

/** Native API-key screens must ask for the same confirmation before creating or rotating a key. */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_70_API_KEY_FRESH_AUTHENTICATION = [
  {
    key: 'settings.apiKeys.reauthDescription',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
] as const satisfies readonly NativeConsumerManifestEntry[]
