import type { NativeConsumerManifestEntry } from './types.mts'

/**
 * Rule action, automod review and rejection copy on the native moderator surfaces. .NET has no
 * reinstate action, so it does not claim the copy for one.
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
    key: 'extracted.communities.communityAutomodActionForm.hideThePostUntilAModeratorApproves_4d7a9e12',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodActionForm.hold_8b0f2c41',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodReviewAction.approveOrRejectItInThe_5f8c1d63',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodReviewAction.correctHold_d17f4a09',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodReviewAction.waitingForApproval_9e3b7c25',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodReviewAction.wrongHold_b4a2e817',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.modQueuePosts.automodRule_2a7d4b18',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.modQueuePosts.heldByAutomod_6c1e5a90',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.communityRows.transparencyCategories.hold',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodReviewPanel.postNotReinstated_c4a8f631',
    consumers: ['swift'],
  },
  {
    key: 'extracted.communities.modQueue.postChangedReviewAgain_5b2e9d14',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodActionForm.approve_6a1d9f04',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.communityAutomodActionForm.approveAPostThatIsWaitingFor_b83c5e17',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.communityAutomodReviewAction.approvedByAutomod_2c7f4b91',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.communityAutomodReviewAction.removeItFromThePostPage_90e2b7d4',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.communityAutomodReviewAction.wrongApproval_7b34e1a8',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.communityAutomodReviewAction.correctApproval_e5a90c26',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.moderation.staffPrivateNote.privateNoteTheAuthorDoesNot_c5d20bca',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
] as const satisfies readonly NativeConsumerManifestEntry[]
