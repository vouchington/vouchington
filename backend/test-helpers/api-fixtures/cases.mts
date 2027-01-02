import { postLimitCases } from './native-post-limit-cases.mts'
import { householdExperienceCases } from './native-household-experience-cases.mts'
import { nativeOmnisearchCases } from './native-omnisearch-cases.mts'
import { nativeTopicRecommendationCreateApiFixtureCases as createCases } from './native-topic-recommendation-create-cases.mts'
import { nativeChatApiFixtureCases } from './native-chat-cases.mts'
import { nativeContentContractApiFixtureCases as contentCases } from './native-content-contract-cases.mts'
import { nativeCommentDescendantContinuationApiFixtureCases as descendantCases } from './native-comment-descendant-continuation-cases.mts'
import { nativeTopicAliasCases } from './native-topic-alias-cases.mts'
import { nativeAsyncContentContractApiFixtureCases as asyncCases } from './native-async-content-contract-cases.mts'
import { nativeRssDeleteConflictApiFixtureCases as rssConflictCases } from './native-rss-delete-conflict-cases.mts'
import { nativePersonalRssWindowApiFixtureCases as rssWindowCases } from './native-personal-rss-window-cases.mts'
import { engineeringOpsApiFixtureCases } from './engineering-ops-cases.mts'
import { dynamicConfigApiFixtureCases } from './dynamic-config-cases.mts'
import { nativeDomainUrlApiFixtureCases } from './native-domain-url-cases.mts'
import { nativePaidCrawlApiFixtureCases } from './native-paid-crawl-cases.mts'
import { nativeCopyrightApiFixtureCases } from './native-copyright-cases.mts'
import { claimantMisuseApiFixtureCases } from './claimant-misuse-cases.mts'
import { webCopyrightGuestApiFixtureCases } from './web-copyright-guest-cases.mts'
import { webCopyrightEuApiFixtureCases } from './web-copyright-eu-cases.mts'
import { copyrightDsaApiFixtureCases } from './copyright-dsa-cases.mts'
import { copyrightTrustedFlaggerApiFixtureCases } from './copyright-trusted-flagger-cases.mts'
import { webCopyrightEmailIntakeApiFixtureCases } from './web-copyright-email-intake-cases.mts'
import { authOAuthApiFixtureCases } from './auth-oauth-cases.mts'
import { rewardsHouseholdApiFixtureCases } from './rewards-household-cases.mts'
import { topicClaimPaginationApiFixtureCases as topicClaimCases } from './topic-claim-pagination-cases.mts'
import { nativeExperienceReferralApiFixtureCases } from './native-experience-referral-cases.mts'
import { nativeReviewLinkedExperiencesApiFixtureCases } from './native-review-linked-experiences-cases.mts'
import { nativeAuthorProofApiFixtureCases } from './native-author-proof-cases.mts'
import { nativeStaffProofApiFixtureCases } from './native-staff-proof-cases.mts'
import { nativeAuthorCommunityReviewApiFixtureCases } from './native-author-community-review-cases.mts'
import { nativeCommunityModlogPostApiFixtureCases } from './native-community-modlog-post-cases.mts'
import { nativeCommentThreadApiFixtureCases } from './native-comment-thread-cases.mts'
import { nativeCommentAncestorPaginationApiFixtureCases } from './native-comment-ancestor-pagination-cases.mts'
import { nativeLandingPageApiFixtureCases } from './native-landing-page-cases.mts'
import { nativeListApiFixtureCases } from './native-list-cases.mts'
import { personalEvalCases } from './native-personal-eval-cases.mts'
import { calibrationCases } from './native-calibration-cases.mts'
import { classifierThresholdApiFixtureCases as classifierCases } from './classifier-threshold-cases.mts'
import { nativeAiCostApiFixtureCases } from './native-ai-cost-cases.mts'
import { nativeMessageApiFixtureCases } from './native-message-cases.mts'
import { nativeStripeReviewCases } from './native-stripe-review-cases.mts'
import { nativeMembershipApiFixtureCases } from './native-membership-cases.mts'
import { nativeImportExportApiFixtureCases } from './native-import-export-cases.mts'
import { nativeRelationLimitApiFixtureCases } from './native-relation-limit-cases.mts'
import { nativeModerationApiFixtureCases } from './native-moderation-cases.mts'
import { nativeTopicExperienceApiFixtureCases } from './native-topic-experience-cases.mts'
import { nativeTopicFollowContextApiFixtureCases } from './native-topic-follow-context-cases.mts'
import { nativeTagsBookmarksApiFixtureCases } from './native-tags-bookmarks-cases.mts'
import { nativeUserAccountDataApiFixtureCases } from './native-user-account-data-cases.mts'
import { nativeUserProfileApiFixtureCases } from './native-user-profile-cases.mts'
import { referralApiFixtureCases } from './referral-cases.mts'
import { fromCaseFile } from './resolve-case-file.mts'
import { swiftApiFixtureCases } from './swift-cases.mts'
import type { ResolvedApiFixtureCase } from './types.mts'
import { webApiFixtureCases } from './web-cases.mts'
import { webHostnameBlockingApiFixtureCases } from './web-hostname-blocking-cases.mts'
const caseRoot = 'backend/test-helpers/api-fixtures/'
export const apiFixtureCases: ResolvedApiFixtureCase[] = [
  ...fromCaseFile(`${caseRoot}native-post-limit-cases.mts`, postLimitCases),
  ...fromCaseFile(`${caseRoot}native-household-experience-cases.mts`, householdExperienceCases),
  ...fromCaseFile(`${caseRoot}native-omnisearch-cases.mts`, nativeOmnisearchCases),
  ...fromCaseFile(`${caseRoot}native-topic-recommendation-create-cases.mts`, createCases),
  ...fromCaseFile(`${caseRoot}native-content-contract-cases.mts`, contentCases),
  ...fromCaseFile(`${caseRoot}native-comment-descendant-continuation-cases.mts`, descendantCases),
  ...fromCaseFile(`${caseRoot}native-stripe-review-cases.mts`, nativeStripeReviewCases),
  ...fromCaseFile(`${caseRoot}native-topic-alias-cases.mts`, nativeTopicAliasCases),
  ...fromCaseFile(
    `${caseRoot}native-topic-experience-cases.mts`,
    nativeTopicExperienceApiFixtureCases,
  ),
  ...fromCaseFile(`${caseRoot}native-async-content-contract-cases.mts`, asyncCases),
  ...fromCaseFile(`${caseRoot}native-rss-delete-conflict-cases.mts`, rssConflictCases),
  ...fromCaseFile(`${caseRoot}native-personal-rss-window-cases.mts`, rssWindowCases),
  ...fromCaseFile(`${caseRoot}topic-claim-pagination-cases.mts`, topicClaimCases),
  ...fromCaseFile(`${caseRoot}copyright-dsa-cases.mts`, copyrightDsaApiFixtureCases),
  ...fromCaseFile(
    `${caseRoot}copyright-trusted-flagger-cases.mts`,
    copyrightTrustedFlaggerApiFixtureCases,
  ),
  ...fromCaseFile(`${caseRoot}web-copyright-eu-cases.mts`, webCopyrightEuApiFixtureCases),
  ...fromCaseFile(`${caseRoot}native-chat-cases.mts`, nativeChatApiFixtureCases),
  ...fromCaseFile(`${caseRoot}native-ai-cost-cases.mts`, nativeAiCostApiFixtureCases),
  ...fromCaseFile(`${caseRoot}native-personal-eval-cases.mts`, personalEvalCases),
  ...fromCaseFile(`${caseRoot}native-calibration-cases.mts`, calibrationCases),
  ...fromCaseFile(`${caseRoot}classifier-threshold-cases.mts`, classifierCases),
  ...authOAuthApiFixtureCases,
  ...rewardsHouseholdApiFixtureCases,
  ...fromCaseFile(`${caseRoot}dynamic-config-cases.mts`, dynamicConfigApiFixtureCases),
  ...fromCaseFile('backend/test-helpers/api-fixtures/web-cases.mts', webApiFixtureCases),
  ...fromCaseFile(`${caseRoot}web-hostname-blocking-cases.mts`, webHostnameBlockingApiFixtureCases),
  ...fromCaseFile(`${caseRoot}native-tags-bookmarks-cases.mts`, nativeTagsBookmarksApiFixtureCases),
  ...fromCaseFile('backend/test-helpers/api-fixtures/referral-cases.mts', referralApiFixtureCases),
  ...fromCaseFile('backend/test-helpers/api-fixtures/swift-cases.mts', swiftApiFixtureCases),
  ...fromCaseFile(
    `${caseRoot}native-experience-referral-cases.mts`,
    nativeExperienceReferralApiFixtureCases,
  ),
  ...fromCaseFile(
    `${caseRoot}native-review-linked-experiences-cases.mts`,
    nativeReviewLinkedExperiencesApiFixtureCases,
  ),
  ...fromCaseFile(`${caseRoot}native-author-proof-cases.mts`, nativeAuthorProofApiFixtureCases),
  ...fromCaseFile(`${caseRoot}native-staff-proof-cases.mts`, nativeStaffProofApiFixtureCases),
  ...fromCaseFile(
    `${caseRoot}native-author-community-review-cases.mts`,
    nativeAuthorCommunityReviewApiFixtureCases,
  ),
  ...fromCaseFile(
    `${caseRoot}native-community-modlog-post-cases.mts`,
    nativeCommunityModlogPostApiFixtureCases,
  ),
  ...fromCaseFile(`${caseRoot}native-comment-thread-cases.mts`, nativeCommentThreadApiFixtureCases),
  ...fromCaseFile(
    'backend/test-helpers/api-fixtures/native-comment-ancestor-pagination-cases.mts',
    nativeCommentAncestorPaginationApiFixtureCases,
  ),
  ...fromCaseFile(`${caseRoot}native-list-cases.mts`, nativeListApiFixtureCases),
  ...fromCaseFile(`${caseRoot}native-landing-page-cases.mts`, nativeLandingPageApiFixtureCases),
  ...fromCaseFile(
    'backend/test-helpers/api-fixtures/native-message-cases.mts',
    nativeMessageApiFixtureCases,
  ),
  ...fromCaseFile(
    'backend/test-helpers/api-fixtures/native-membership-cases.mts',
    nativeMembershipApiFixtureCases,
  ),
  ...fromCaseFile(
    'backend/test-helpers/api-fixtures/native-import-export-cases.mts',
    nativeImportExportApiFixtureCases,
  ),
  ...fromCaseFile(
    'backend/test-helpers/api-fixtures/native-relation-limit-cases.mts',
    nativeRelationLimitApiFixtureCases,
  ),
  ...fromCaseFile(
    'backend/test-helpers/api-fixtures/native-moderation-cases.mts',
    nativeModerationApiFixtureCases,
  ),
  ...fromCaseFile(
    'backend/test-helpers/api-fixtures/native-user-account-data-cases.mts',
    nativeUserAccountDataApiFixtureCases,
  ),
  ...fromCaseFile(
    'backend/test-helpers/api-fixtures/native-user-profile-cases.mts',
    nativeUserProfileApiFixtureCases,
  ),
  ...fromCaseFile(
    'backend/test-helpers/api-fixtures/native-domain-url-cases.mts',
    nativeDomainUrlApiFixtureCases,
  ),
  ...fromCaseFile(
    'backend/test-helpers/api-fixtures/native-paid-crawl-cases.mts',
    nativePaidCrawlApiFixtureCases,
  ),
  ...fromCaseFile(`${caseRoot}claimant-misuse-cases.mts`, claimantMisuseApiFixtureCases),
  ...fromCaseFile(`${caseRoot}native-copyright-cases.mts`, nativeCopyrightApiFixtureCases),
  ...fromCaseFile(
    'backend/test-helpers/api-fixtures/web-copyright-guest-cases.mts',
    webCopyrightGuestApiFixtureCases,
  ),
  ...fromCaseFile(
    'backend/test-helpers/api-fixtures/web-copyright-email-intake-cases.mts',
    webCopyrightEmailIntakeApiFixtureCases,
  ),
  ...fromCaseFile(`${caseRoot}engineering-ops-cases.mts`, engineeringOpsApiFixtureCases),
  ...fromCaseFile(
    `${caseRoot}native-topic-follow-context-cases.mts`,
    nativeTopicFollowContextApiFixtureCases,
  ),
]
