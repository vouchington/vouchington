import type { NativeConsumerManifestEntry } from './types.mts'

/**
 * Native screens that delete the account ask for the same confirmation as web. App connection approval
 * is a web page, so neither app uses the consent text.
 */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_71_ACCOUNT_CONFIRMATION = [
  {
    key: 'settings.deleteAccount.reauthDescription',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'shared.oauth.consent.reauthDescription',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
] as const satisfies readonly NativeConsumerManifestEntry[]
