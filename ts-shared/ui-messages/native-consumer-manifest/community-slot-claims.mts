import type { NativeConsumerManifestEntry } from './types.mts'

export const COMMUNITY_SLOT_CLAIMS = [
  {
    key: 'extracted.communities.classifierSlot.active',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.claim',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.claimed',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.covered',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.failed',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.limit',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.membership',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.moveLabel',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.moveWarning',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.moved',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.paused',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.pausedAtLimit',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.pausedOwned',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.release',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.releaseWarning',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.released',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.title',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.usage',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
] as const satisfies readonly NativeConsumerManifestEntry[]
