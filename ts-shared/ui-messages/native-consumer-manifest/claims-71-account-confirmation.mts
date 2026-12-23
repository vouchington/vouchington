import type { NativeConsumerManifestEntry } from './types.mts'

/** Native screens that delete the account or connect an app must ask for the same confirmation. */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_71_ACCOUNT_CONFIRMATION = [
  {
    key: 'settings.deleteAccount.reauthDescription',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'shared.oauth.consent.reauthDescription',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
] as const satisfies readonly NativeConsumerManifestEntry[]
