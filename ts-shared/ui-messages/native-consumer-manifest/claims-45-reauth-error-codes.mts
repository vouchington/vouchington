import type { NativeConsumerManifestEntry } from './types.mts'

export const NATIVE_CONSUMER_MANIFEST_CLAIMS_45_REAUTH_ERROR_CODES = [
  { key: 'shared.reauthConfirmation.canceled', consumers: ['dotnet', 'swift'] },
  { key: 'shared.reauthConfirmation.chooseAnotherMethod', consumers: ['dotnet', 'swift'] },
  { key: 'shared.reauthConfirmation.expired', consumers: ['dotnet', 'swift'] },
  { key: 'shared.signInMethodRemoval.lastMethod', consumers: ['dotnet', 'swift'] },
  { key: 'shared.signInMethodRemoval.staffMfa', consumers: ['dotnet', 'swift'] },
  { key: 'shared.staffMfaBanner.body', consumers: ['dotnet', 'swift'] },
  { key: 'shared.staffMfaBanner.link', consumers: ['dotnet', 'swift'] },
  { key: 'shared.staffMfaBanner.title', consumers: ['dotnet', 'swift'] },
] as const satisfies readonly NativeConsumerManifestEntry[]
