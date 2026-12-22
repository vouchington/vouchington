import type { NativeConsumerManifestEntry } from './types.mts'

/**
 * Web copy the native apps still need: topic follow context (vouchington-clients#970), dynamic
 * config save outcomes (vouchington-clients#971), invite recipient and status labels
 * (vouchington-clients#979) and past community restriction statuses. The .NET-only keys are
 * statuses that Swift already shows with its own texts. Adoption is pending.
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
    'moderation.communityBans.expired',
  ].map(key => ({ key, consumers: ['dotnet', 'swift'], pending: true })),
  ...[
    'extracted.communities.inviteItem.accepted_a00fb0c5',
    'extracted.communities.inviteItem.pending_331551b0',
    'extracted.communities.inviteItem.revoked_f6f738d0',
    'moderation.communityBans.lifted',
  ].map(key => ({ key, consumers: ['dotnet'], pending: true })),
] as readonly NativeConsumerManifestEntry[]
