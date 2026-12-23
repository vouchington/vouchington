import type { NativeConsumerManifestEntry } from './types.mts'

/**
 * Rule action and automod review copy on both native moderator surfaces. The Hold copy awaits
 * adoption (vouchington-clients#1001). That work also stops using the flags panel's Dismiss label,
 * so its claim is pending until the apps drop it and it can be removed.
 */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_30_COMMUNITY_AUTOMOD = [
  {
    key: 'extracted.communities.communityAutomodActionForm.automodAction_83211784',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodActionForm.keepThePostPublishedTheFlagAppears_01b0cba0',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodActionForm.recordOnly_c9184072',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodActionForm.removeThePostFromTheCommunityRight_215c4ec5',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodActionForm.unpublish_2db04a54',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodFlagsPanel.dismiss_48845bff',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.communityAutomodActionForm.hideThePostUntilAModeratorApproves_4d7a9e12',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.communityAutomodActionForm.hold_8b0f2c41',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.communityAutomodReviewAction.approveOrRejectItInThe_5f8c1d63',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.communityAutomodReviewAction.correctHold_d17f4a09',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.communityAutomodReviewAction.waitingForApproval_9e3b7c25',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.communityAutomodReviewAction.wrongHold_b4a2e817',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.modQueuePosts.automodRule_2a7d4b18',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.modQueuePosts.heldByAutomod_6c1e5a90',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'native.swift.communityRows.transparencyCategories.hold',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
] as const satisfies readonly NativeConsumerManifestEntry[]
