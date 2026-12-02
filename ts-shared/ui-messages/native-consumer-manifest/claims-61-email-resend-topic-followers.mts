import type { NativeConsumerManifestEntry } from './types.mts'

/**
 * Email code resend countdown copy for vouchington-clients#767 and topic follower-section copy for
 * vouchington-clients#758. Adoption is pending.
 */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_61_EMAIL_RESEND_TOPIC_FOLLOWERS = [
  'extracted.emailCodeResend.recentlySent',
  'extracted.emailCodeResend.resendIn',
  'extracted.topics.topicFollowContext.fromPeopleYouFollow_b18bce42',
  'extracted.topics.topicFollowerSection.keepLooking',
  'extracted.topics.topicFollowerSection.loadFailed',
  'extracted.topics.topicFollowerSection.lowerBoundCount',
  'extracted.topics.topicFollowerSection.noMatchesYet',
].map(key => ({
  key,
  consumers: ['dotnet', 'swift'],
  pending: true,
})) as readonly NativeConsumerManifestEntry[]
