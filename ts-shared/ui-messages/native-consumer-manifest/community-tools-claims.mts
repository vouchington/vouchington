import type { NativeConsumerManifestEntry } from './types.mts'

export const COMMUNITY_TOOLS_CLAIMS = [
  {
    key: 'extracted.communities.classifierSlot.active',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.claim',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.claimed',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.covered',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.failed',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.limit',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.membership',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.moveLabel',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.moveWarning',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.moved',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.paused',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.pausedAtLimit',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.pausedOwned',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.release',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.releaseWarning',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.released',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.title',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.classifierSlot.usage',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.communityAgentPromptForm.promptIsRequired_f7f8a443',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAgentPromptTestPanel.noProjectedMatches_713caf31',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodActionForm.approveAPostThatIsWaitingFor_b83c5e17',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodActionForm.approve_6a1d9f04',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodActionForm.automodAction_83211784',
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
    key: 'extracted.communities.communityAutomodReviewAction.approveOrRejectItInThe_5f8c1d63',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodReviewAction.approvedByAutomod_2c7f4b91',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodReviewAction.correctApproval_e5a90c26',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodReviewAction.correctHold_d17f4a09',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodReviewAction.reinstate_67cbd550',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodReviewAction.removeItFromThePostPage_90e2b7d4',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodReviewAction.untitledPost_45419482',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodReviewAction.waitingForApproval_9e3b7c25',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodReviewAction.wrongApproval_7b34e1a8',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodReviewAction.wrongHold_b4a2e817',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodReviewPanel.failedToSaveAutomodReview_c1bee2b5',
    consumers: ['dotnet', 'swift'],
  },
  // Both apps reuse this automod notice when a modlog reinstate action applies no change.
  {
    key: 'extracted.communities.communityAutomodReviewPanel.postNotReinstated_c4a8f631',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodReviewPanel.postReinstated_7ba8307f',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityMemberRow.unknownUser_0bca6947',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'extracted.communities.invitation.join', consumers: ['dotnet', 'swift'], pending: true },
  {
    key: 'extracted.communities.invitation.linkNotice',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  // Swift uses its own accepted, pending and revoked labels. Both apps use declined here.
  { key: 'extracted.communities.inviteItem.accepted_a00fb0c5', consumers: ['dotnet'] },
  { key: 'extracted.communities.inviteItem.declined_dce083a2', consumers: ['dotnet', 'swift'] },
  { key: 'extracted.communities.inviteItem.pending_331551b0', consumers: ['dotnet'] },
  { key: 'extracted.communities.inviteItem.revoked_f6f738d0', consumers: ['dotnet'] },
  {
    key: 'extracted.communities.modQueue.postChangedReviewAgain_5b2e9d14',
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
    key: 'extracted.communities.modmailInbox.anonymousRequest_66f732e1',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.modmailInbox.assignedToAssignedmodid_8de12935',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.modmailInbox.userSubjectuserid_8254fa04',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'native.communities.automodEstimateSample', consumers: ['dotnet', 'swift'] },
  { key: 'native.communities.automodSampleSummary', consumers: ['dotnet', 'swift'] },
  { key: 'native.communities.membershipLimitReached', consumers: ['dotnet', 'swift'] },
  { key: 'native.communities.moderatorLimitReached', consumers: ['dotnet', 'swift'] },
  { key: 'native.communities.postAlreadyDecided', consumers: ['dotnet', 'swift'] },
] as const satisfies readonly NativeConsumerManifestEntry[]
