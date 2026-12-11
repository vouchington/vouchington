import type { NativeConsumerManifestEntry } from './types.mts'

export const NATIVE_CONSUMER_MANIFEST_CLAIMS_64_TOPIC_EXPERIENCES = [
  'shared.topicExperiences.empty',
  'shared.topicExperiences.freeForm',
  'shared.topicExperiences.noDate',
  'shared.topicExperiences.summary',
  'shared.topicExperiences.timeline',
  'shared.topicExperiences.untitled',
].map(key => ({
  key,
  consumers: ['dotnet', 'swift'],
  pending: true,
})) satisfies readonly NativeConsumerManifestEntry[]
