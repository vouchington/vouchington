import type { NativeConsumerManifestEntry } from './types.mts'

/**
 * Web copy the native apps share: topic follow context, dynamic config save outcomes, invite
 * recipient and status labels, past community ban states and the empty rule simulation. The
 * .NET-only keys are invite statuses that Swift already shows with its own texts. The simulation
 * text (vouchington-clients#1005) and the blank rule text error (vouchington-clients#1020) are
 * pending on both apps.
 */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_68_NATIVE_FOLLOW_UP_COPY = [
  ...[
    'extracted.communities.communityMemberRow.unknownUser_0bca6947',
    'extracted.communities.inviteItem.declined_dce083a2',
    'extracted.dynamicConfig.fieldRow.conflict',
    'extracted.dynamicConfig.fieldRow.historyMissing',
    'extracted.dynamicConfig.fieldRow.storedValue',
    'extracted.social.followContextCard.andOverflowMore_221c6bd9',
    'extracted.topics.topicFollowContext.followThisTopic_5b12931d',
    'extracted.topics.topicFollowContext.negativeSignalsForThisTopic_d8ffd099',
    'extracted.topics.topicFollowContext.noFollowedUsersFollowThisTopic_25a8aed7',
    'extracted.topics.topicFollowContext.noFollowedUsersLeftANegativeSignalForThis_d22b1c9b',
    'extracted.topics.topicFollowContext.noFollowedUsersLeftAPositiveSignalForThis_48c0c962',
    'extracted.topics.topicFollowContext.positiveSignalsForThisTopic_a4338781',
  ].map(key => ({ key, consumers: ['dotnet', 'swift'] })),
  {
    key: 'extracted.communities.communityAgentPromptForm.promptIsRequired_f7f8a443',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.communityAgentPromptTestPanel.noProjectedMatches_713caf31',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  { key: 'moderation.communityBans.expired', consumers: ['dotnet', 'swift'] },
  { key: 'moderation.communityBans.lifted', consumers: ['dotnet', 'swift'] },
  ...[
    'extracted.communities.inviteItem.accepted_a00fb0c5',
    'extracted.communities.inviteItem.pending_331551b0',
    'extracted.communities.inviteItem.revoked_f6f738d0',
  ].map(key => ({ key, consumers: ['dotnet'] })),
] as readonly NativeConsumerManifestEntry[]
