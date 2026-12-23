import type { NativeConsumerManifestEntry } from './types.mts'

/** Native screens that delete the account ask for the same confirmation as web. */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_71_ACCOUNT_CONFIRMATION = [
  {
    key: 'settings.deleteAccount.reauthDescription',
    consumers: ['dotnet', 'swift'],
  },
] as const satisfies readonly NativeConsumerManifestEntry[]
