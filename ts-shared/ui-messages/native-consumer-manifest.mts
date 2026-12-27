import { NATIVE_CONSUMER_MANIFEST_CLAIM_SLICES_01_TO_50 } from './native-consumer-manifest/claim-slices-01-to-50.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_51_PENALTY_REVIEWS } from './native-consumer-manifest/claims-51-penalty-reviews.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_52_MCP_FACTS } from './native-consumer-manifest/claims-52-mcp-facts.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_53_DISPUTE_RUN_OUTCOMES } from './native-consumer-manifest/claims-53-dispute-run-outcomes.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_54_AI_RUN_STATUS } from './native-consumer-manifest/claims-54-ai-run-status.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_55_NOTIFICATION_KINDS } from './native-consumer-manifest/claims-55-notification-kinds.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_56_CAPPED_REQUEST_COPY } from './native-consumer-manifest/claims-56-capped-request-copy.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_57_COPYRIGHT_TARGET_LIMIT } from './native-consumer-manifest/claims-57-copyright-target-limit.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_58_POST_CATEGORY_LIMIT } from './native-consumer-manifest/claims-58-post-category-limit.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_59_COPYRIGHT_SUBMISSION_IN_PROGRESS } from './native-consumer-manifest/claims-59-copyright-submission-in-progress.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_60_EXPERIENCE_FIELD_ERRORS } from './native-consumer-manifest/claims-60-experience-field-errors.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_61_EMAIL_RESEND_TOPIC_FOLLOWERS } from './native-consumer-manifest/claims-61-email-resend-topic-followers.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_62_EXPERIENCE_SERIES } from './native-consumer-manifest/claims-62-experience-series.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_63_REVIEW_EXPERIENCE_LINKS } from './native-consumer-manifest/claims-63-review-experience-links.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_64_TOPIC_EXPERIENCES } from './native-consumer-manifest/claims-64-topic-experiences.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_65_LOGIN_AND_POSTS } from './native-consumer-manifest/claims-65-login-and-posts.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_66_MODMAIL_NAMES } from './native-consumer-manifest/claims-66-modmail-names.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_67_ANALYTICS_AND_RESTRICTIONS } from './native-consumer-manifest/claims-67-analytics-and-restrictions.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_68_NATIVE_FOLLOW_UP_COPY } from './native-consumer-manifest/claims-68-native-follow-up-copy.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_69_IMPORT_RESULTS } from './native-consumer-manifest/claims-69-import-results.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_70_API_KEY_FRESH_AUTHENTICATION } from './native-consumer-manifest/claims-70-api-key-fresh-authentication.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_71_ACCOUNT_CONFIRMATION } from './native-consumer-manifest/claims-71-account-confirmation.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_72_HOUSEHOLD_FINANCIAL_ACCESS } from './native-consumer-manifest/claims-72-household-financial-access.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_73_NATIVE_CLIENT_FOLLOW_UPS } from './native-consumer-manifest/claims-73-native-client-follow-ups.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_74_COMMUNITIES_FEED } from './native-consumer-manifest/claims-74-communities-feed.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_75_AUTHOR_COMMUNITY_REVIEW } from './native-consumer-manifest/claims-75-author-community-review.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_76_COMMUNITY_MODLOG_POSTS } from './native-consumer-manifest/claims-76-community-modlog-posts.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_77_MODERATOR_REMOVED_POST } from './native-consumer-manifest/claims-77-moderator-removed-post.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_78_AUTHOR_REJECTED_POST } from './native-consumer-manifest/claims-78-author-rejected-post.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_78_MEMBERSHIP_NOTICES } from './native-consumer-manifest/claims-78-membership-notices.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_79_REINSTATE_RETURNED_TO_QUEUE } from './native-consumer-manifest/claims-79-reinstate-returned-to-queue.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_80_CHANGED_POST_REJECTION } from './native-consumer-manifest/claims-80-changed-post-rejection.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_81_COMMENT_PENDING_REVIEW } from './native-consumer-manifest/claims-81-comment-pending-review.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_81_RESERVED_USERNAME } from './native-consumer-manifest/claims-81-reserved-username.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_82_EXPERIENCE_FILTERS } from './native-consumer-manifest/claims-82-experience-filters.mts'
import { NATIVE_CONSUMER_MANIFEST_CLAIMS_82_LOGIN_ATTEMPT_EXPIRED } from './native-consumer-manifest/claims-82-login-attempt-expired.mts'
import type { NativeConsumerManifestEntry } from './native-consumer-manifest/types.mts'

export type {
  NativeConsumer,
  NativeConsumerManifestEntry,
} from './native-consumer-manifest/types.mts'

/** Canonical catalog paths consumed by native clients, assembled from sorted cap-sized claim slices. */
const NATIVE_CONSUMER_MANIFEST_CLAIM_SLICES: readonly (readonly NativeConsumerManifestEntry[])[] = [
  ...NATIVE_CONSUMER_MANIFEST_CLAIM_SLICES_01_TO_50,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_51_PENALTY_REVIEWS,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_52_MCP_FACTS,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_53_DISPUTE_RUN_OUTCOMES,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_54_AI_RUN_STATUS,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_55_NOTIFICATION_KINDS,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_56_CAPPED_REQUEST_COPY,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_57_COPYRIGHT_TARGET_LIMIT,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_58_POST_CATEGORY_LIMIT,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_59_COPYRIGHT_SUBMISSION_IN_PROGRESS,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_60_EXPERIENCE_FIELD_ERRORS,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_61_EMAIL_RESEND_TOPIC_FOLLOWERS,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_62_EXPERIENCE_SERIES,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_63_REVIEW_EXPERIENCE_LINKS,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_64_TOPIC_EXPERIENCES,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_65_LOGIN_AND_POSTS,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_66_MODMAIL_NAMES,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_67_ANALYTICS_AND_RESTRICTIONS,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_68_NATIVE_FOLLOW_UP_COPY,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_69_IMPORT_RESULTS,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_70_API_KEY_FRESH_AUTHENTICATION,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_71_ACCOUNT_CONFIRMATION,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_72_HOUSEHOLD_FINANCIAL_ACCESS,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_73_NATIVE_CLIENT_FOLLOW_UPS,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_74_COMMUNITIES_FEED,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_75_AUTHOR_COMMUNITY_REVIEW,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_76_COMMUNITY_MODLOG_POSTS,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_77_MODERATOR_REMOVED_POST,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_78_AUTHOR_REJECTED_POST,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_78_MEMBERSHIP_NOTICES,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_79_REINSTATE_RETURNED_TO_QUEUE,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_80_CHANGED_POST_REJECTION,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_81_COMMENT_PENDING_REVIEW,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_81_RESERVED_USERNAME,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_82_EXPERIENCE_FILTERS,
  NATIVE_CONSUMER_MANIFEST_CLAIMS_82_LOGIN_ATTEMPT_EXPIRED,
]

export const NATIVE_CONSUMER_MANIFEST =
  NATIVE_CONSUMER_MANIFEST_CLAIM_SLICES.flat().toSorted(compareManifestEntries)

function compareManifestEntries(
  left: NativeConsumerManifestEntry,
  right: NativeConsumerManifestEntry,
): number {
  return left.key < right.key ? -1 : left.key > right.key ? 1 : 0
}
