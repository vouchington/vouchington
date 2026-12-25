import type { NativeConsumerManifestEntry } from './types.mts'

export const NATIVE_CONSUMER_MANIFEST_CLAIMS_63_REVIEW_EXPERIENCE_LINKS = [
  {
    key: 'extracted.posts.reviewLinkedExperiences.choose',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.posts.reviewLinkedExperiences.empty',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.posts.reviewLinkedExperiences.loadFailed',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.posts.reviewLinkedExperiences.matchAnonymity',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.posts.reviewLinkedExperiences.title',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.posts.reviewLinkedExperiences.untitled',
    consumers: ['dotnet', 'swift'],
  },
] as const satisfies readonly NativeConsumerManifestEntry[]
