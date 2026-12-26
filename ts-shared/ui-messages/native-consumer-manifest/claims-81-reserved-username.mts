import type { NativeConsumerManifestEntry } from './types.mts'

export const NATIVE_CONSUMER_MANIFEST_CLAIMS_81_RESERVED_USERNAME = [
  { key: 'settings.usernameReserved', consumers: ['dotnet', 'swift'], pending: true },
] as const satisfies readonly NativeConsumerManifestEntry[]
