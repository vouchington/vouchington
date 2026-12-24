import type { NativeConsumerManifestEntry } from './types.mts'

/** The apps' topic Experiences page (vouchington-clients#1101). */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_64_TOPIC_EXPERIENCES = [
  ...[
    'shared.topicExperiences.empty',
    'shared.topicExperiences.freeForm',
    'shared.topicExperiences.noDate',
    'shared.topicExperiences.summary',
    'shared.topicExperiences.timeline',
    'shared.topicExperiences.untitled',
  ].map(key => ({ key, consumers: ['dotnet', 'swift'] as const })),
  {
    // The web shows this under the empty list; the apps show only the title so far.
    key: 'extracted.posts.postList.tryAdjustingYourSearchOrFilters_54f7b4c2',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
] satisfies readonly NativeConsumerManifestEntry[]
