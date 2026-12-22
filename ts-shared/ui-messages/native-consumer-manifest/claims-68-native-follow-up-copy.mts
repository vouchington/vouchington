import type { NativeConsumerManifestEntry } from './types.mts'

/**
 * Web copy the native apps still need: topic follow context (vouchington-clients#970), dynamic
 * config save outcomes (vouchington-clients#971) and invite recipient labels
 * (vouchington-clients#972). Adoption is pending.
 */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_68_NATIVE_FOLLOW_UP_COPY = [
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
].map(key => ({
  key,
  consumers: ['dotnet', 'swift'],
  pending: true,
})) satisfies readonly NativeConsumerManifestEntry[]
