import type { NativeConsumerManifestEntry } from './types.mts'

export const NATIVE_CONSUMER_MANIFEST_CLAIMS_62_EXPERIENCE_SERIES = [
  {
    key: 'shared.experienceSeries.addFollowUp',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'shared.experienceSeries.latest',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'shared.experienceSeries.next',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'shared.experienceSeries.previous',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'shared.experienceSeries.untitled',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'shared.experienceSeries.management', consumers: ['dotnet', 'swift'] },
  { key: 'shared.experienceSeries.unavailable', consumers: ['dotnet', 'swift'] },
  { key: 'shared.experienceSeries.unfollow', consumers: ['dotnet', 'swift'] },
  { key: 'shared.experienceSeries.unsubscribe', consumers: ['dotnet', 'swift'] },
] as const satisfies readonly NativeConsumerManifestEntry[]
