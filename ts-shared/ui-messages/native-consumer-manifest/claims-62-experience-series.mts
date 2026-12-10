import type { NativeConsumerManifestEntry } from './types.mts'

export const NATIVE_CONSUMER_MANIFEST_CLAIMS_62_EXPERIENCE_SERIES = [
  {
    key: 'shared.experienceSeries.addFollowUp',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'shared.experienceSeries.latest',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'shared.experienceSeries.next',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'shared.experienceSeries.previous',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'shared.experienceSeries.untitled',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
] as const satisfies readonly NativeConsumerManifestEntry[]
