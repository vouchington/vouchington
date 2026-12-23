import type { NativeConsumerManifestEntry } from './types.mts'

/** The result of a topic or source import, with a reason for each address that failed. */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_69_IMPORT_RESULTS = [
  { key: 'shared.importResult.alreadyFollowed', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'shared.importResult.failedTitle', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'shared.importResult.failuresNotLoaded', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'shared.importResult.invalidUrl', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'shared.importResult.newlyFollowed', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'shared.importResult.noFeed', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'shared.importResult.notImported', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'shared.importResult.processing', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'shared.importResult.putBack', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'shared.importResult.suggested', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'shared.importResult.timeout', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'shared.importResult.unknown', consumers: ['dotnet', 'swift'], pending: true },
] as const satisfies readonly NativeConsumerManifestEntry[]
