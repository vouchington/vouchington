import type { NativeConsumerManifestEntry } from './types.mts'

/**
 * The Communities post feed and its switcher (vouchington-clients#1030), and the sharer line on .NET
 * feed rows (vouchington-clients#1056). Labels an app already claims under another key on the same
 * copy are not repeated.
 */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_74_COMMUNITIES_FEED = [
  {
    key: 'extracted.feed.feedPostListPage.browseCommunities_4f63de11',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.feed.feedPostListPage.joinCommunitiesToSeePosts_bf81c6f4',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.feed.feedSubFilterTabs.feedFilters_57702fa5',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.lib.feedRouteConfigData.communityPosts_d7b5dd37',
    consumers: ['swift'],
    pending: true,
  },
  {
    key: 'extracted.lib.feedRouteConfigData.following_344b4271',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.lib.feedRouteConfigData.people_7db20897',
    consumers: ['dotnet'],
    pending: true,
  },
  {
    key: 'extracted.lib.feedRouteConfigData.postsFromCommunitiesYouJoined_bc1ac1e1',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  { key: 'native.dotnet.feed.sharedByUser', consumers: ['dotnet'], pending: true },
] as const satisfies readonly NativeConsumerManifestEntry[]
