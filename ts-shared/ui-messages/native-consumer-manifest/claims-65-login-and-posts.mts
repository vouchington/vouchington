import type { NativeConsumerManifestEntry } from './types.mts'

export const NATIVE_CONSUMER_MANIFEST_CLAIMS_65_LOGIN_AND_POSTS = [
  'shared.login.follow',
  'shared.login.subtitle',
  'shared.login.vote',
  'shared.login.write',
  'shared.postDeletion.appeal',
  'shared.postDeletion.removed',
  'shared.postDeletion.summary',
  'shared.postDeletion.deleted',
  'shared.postDeletion.website',
  'shared.postType.article',
  'shared.postType.blogPost',
  'shared.postType.blogPosts',
  'shared.postType.comment',
  'shared.postType.discussion',
  'shared.postType.experience',
  'shared.postType.link',
  'shared.postType.review',
  'shared.postType.story',
  'shared.postType.topicRecommendation',
].map(key => ({
  key,
  consumers: ['dotnet', 'swift'],
  pending: true,
})) satisfies readonly NativeConsumerManifestEntry[]
