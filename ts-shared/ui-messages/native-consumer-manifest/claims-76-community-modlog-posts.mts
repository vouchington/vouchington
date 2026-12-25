import type { NativeConsumerManifestEntry } from './types.mts'

/**
 * The post, the rule and Reinstate in community moderation history (vouchington-clients#1072). The
 * notice for a post that was not reinstated is claimed with the automod review texts.
 */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_76_COMMUNITY_MODLOG_POSTS = [
  {
    key: 'extracted.communities.communityAutomodReviewAction.reinstate_67cbd550',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodReviewAction.untitledPost_45419482',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodReviewPanel.failedToSaveAutomodReview_c1bee2b5',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodReviewPanel.postReinstated_7ba8307f',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'moderation.modlog.comment',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'moderation.modlog.commentDeleted',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'moderation.modlog.commentUnavailable',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'moderation.modlog.postDeleted',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'moderation.modlog.postUnavailable',
    consumers: ['dotnet', 'swift'],
  },
] as const satisfies readonly NativeConsumerManifestEntry[]
