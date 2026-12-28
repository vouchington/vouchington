import type { NativeConsumerManifestEntry } from './types.mts'

export const DIRECT_MESSAGE_CLAIMS = [
  { key: 'shared.requestError.participantBlocked', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'shared.requestError.participantChanged', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'shared.requestError.participantLimit', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'shared.requestError.participantRefresh', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'shared.requestError.participantRefused', consumers: ['dotnet', 'swift'], pending: true },
] as const satisfies readonly NativeConsumerManifestEntry[]
