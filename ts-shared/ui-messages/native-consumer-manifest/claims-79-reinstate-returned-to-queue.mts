import type { NativeConsumerManifestEntry } from './types.mts'

/**
 * Copy shown when reinstating a removed post returns it to the approval queue
 * (vouchington-clients#1120).
 */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_79_REINSTATE_RETURNED_TO_QUEUE = [
  {
    key: 'moderation.modlog.returnedToQueue',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'moderation.reinstate.approveToPublish',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'moderation.reinstate.openQueue',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
] as const satisfies readonly NativeConsumerManifestEntry[]
