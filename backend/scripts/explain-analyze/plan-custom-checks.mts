import { assertRssUnmatchedAliasWork } from './plan-custom/rss-feed-page-workload-ceilings.mts'
import type { ExplainResult } from '@vouchington/explain-plan'
import { assertRssHardDeleteRecoverySeek } from './plan-custom/rss-hard-delete.mts'
import {
  assertDispatchWorkPlan,
  assertReferralDispatchPagePlan,
} from './plan-custom/dispatch-work.mts'
import { assertMediaDeliveryReplayPlan } from './plan-custom/media-delivery-replay.mts'
import { assertAppleNotificationRecoveryPlan } from './plan-custom/membership-apple-notifications.mts'
import { assertAdminEmailIndexPlan } from './plan-custom/admin-email.mts'
import { assertBatchPickEvaluatedOnce } from './plan-custom/batch-pick-once.mts'
import { assertClassifierHumanVoteComparisonPlanIfApplicable } from './plan-custom/classifier-human-vote-comparison.mts'
import { assertCopyrightPendingEnforcementBuffers } from './plan-custom/copyright-pending-enforcement.mts'
import { assertCopyrightStatementFactsIsTargetBounded } from './plan-custom/copyright-statement-facts.mts'
import { assertClaimantMisuseCursorSeek } from './plan-custom/claimant-misuse-cursor.mts'
import { assertEmbeddingReconciliationPlanIfApplicable } from './plan-custom/embedding-reconciliation.mts'
import { assertPaginationPlanShape } from './plan-custom/pagination-gates.mts'
import { assertPostTopicMembershipIsReused } from './plan-custom/post-topic-membership.mts'
import { assertTopicAliasPrefixCandidates } from './plan-custom/topic-alias-prefix.mts'
import { assertTopicMergeAliasCursorSeek } from './plan-custom/topic-merge-alias-cursor.mts'
import { assertTopicMergeParentCursorSeek } from './plan-custom/topic-merge-parent-cursor.mts'
import {
  assertTopicMergeCompatibilityCursorSeek,
  assertTopicMergePriorityCursorSeek,
} from './plan-custom/topic-merge-preflight-cursor.mts'
import { assertPostCreationBypassPointRead } from './plan-custom/post-creation-bypass.mts'
import { assertRemoteFollowerPagePlanShapeIfApplicable } from './plan-custom/remote-followers.mts'
import { assertReviewRatingWriteBufferBound } from './plan-custom/review-rating-writes.mts'
import { assertReviewSuccessionCandidatePlanIfApplicable } from './plan-custom/review-succession.mts'
import { assertRssFeedPageWorkloadIsBounded } from './plan-custom/rss-feed-page-workload.mts'
import { assertRssDispatchEligibleRawBudgetBuffers } from './plan-custom/rss-dispatch-raw-budget.mts'
import { assertRssRecencyLateCursorPlan } from './plan-custom/rss-recency-cursor.mts'
import { assertRssPendingCategoryRankPlan } from './plan-custom/rss-pending-category-rank.mts'
import {
  assertSearchCommunitiesEligibilityIsIndexed,
  assertSearchCommunityMemberCandidates,
} from './plan-custom/search-communities.mts'
import { assertSemanticPostCandidatePlan } from './plan-custom/semantic-post.mts'
import { assertSemanticRssSearchPlan } from './plan-custom/semantic-rss.mts'
import { assertSemanticTopicSearchPlan } from './plan-custom/semantic-topic.mts'
import { assertToolsSemanticTopicSearchPlan } from './plan-custom/tools-semantic-topic.mts'
import { assertStoryMemberPagePlan } from './plan-custom/story-member-pages.mts'
import { assertStoryProjectionClaimCandidates } from './plan-custom/story-projection-claim.mts'
import { assertCorePlanCheck } from './plan-custom/core-special.mts'
import { assertUsernamePrefixWalk } from './plan-custom/username-prefix.mts'
import { assertReferralFeedOwnerWalk } from './plan-custom/referral-feed.mts'

const customChecks: Readonly<Record<string, (result: ExplainResult) => void>> = {
  dispatchUrlHostnameHealthy: result => assertDispatchWorkPlan('hostname-healthy', result),
  dispatchUrlHostnameFailing: result => assertDispatchWorkPlan('hostname-failing', result),
  dispatchUrlTier1: result => assertDispatchWorkPlan('tier1', result),
  dispatchUrlTier2: result => assertDispatchWorkPlan('tier2', result),
  dispatchReferralCrawlSelectivity: result => assertDispatchWorkPlan('crawl', result),
  dispatchReferralUnfurlSelectivity: result => assertDispatchWorkPlan('unfurl', result),
  dispatchReferralCrawlPage: result => assertReferralDispatchPagePlan('crawl_due', result),
  dispatchReferralUnfurlPage: result => assertReferralDispatchPagePlan('unfurl_requested', result),
  mediaDeliveryReplay: assertMediaDeliveryReplayPlan,
  appleNotificationRecovery: assertAppleNotificationRecoveryPlan,
  adminEmail: assertAdminEmailIndexPlan,
  batchPickEvaluatedOnce: assertBatchPickEvaluatedOnce,
  classifierBatch: assertClassifierHumanVoteComparisonPlanIfApplicable,
  copyrightFacts: assertCopyrightStatementFactsIsTargetBounded,
  copyrightPendingEnforcementBuffers: assertCopyrightPendingEnforcementBuffers,
  claimantMisuseCursorSeek: assertClaimantMisuseCursorSeek,
  embeddingFirstPost: assertEmbeddingReconciliationPlanIfApplicable,
  paginationSpecial: assertPaginationPlanShape,
  referralFeedOwnerWalk: assertReferralFeedOwnerWalk,
  postCreationBypassPointRead: assertPostCreationBypassPointRead,
  postTopicMembership: assertPostTopicMembershipIsReused,
  topicAliasPrefixCandidates: assertTopicAliasPrefixCandidates,
  topicMergeAliasCursorSeek: assertTopicMergeAliasCursorSeek,
  topicMergeParentCursorSeek: assertTopicMergeParentCursorSeek,
  topicMergeCompatibilityCursorSeek: assertTopicMergeCompatibilityCursorSeek,
  topicMergePriorityCursorSeek: assertTopicMergePriorityCursorSeek,
  remoteFollowers: assertRemoteFollowerPagePlanShapeIfApplicable,
  reviewRatingWriteBufferBound: assertReviewRatingWriteBufferBound,
  reviewSuccession: assertReviewSuccessionCandidatePlanIfApplicable,
  rssUnmatchedAliasWork: assertRssUnmatchedAliasWork,
  rssFeedPageWorkload: assertRssFeedPageWorkloadIsBounded,
  rssDispatchEligibleRawBudgetBuffers: assertRssDispatchEligibleRawBudgetBuffers,
  rssHardDeleteRecoverySeek: assertRssHardDeleteRecoverySeek,
  rssRecencyCursor: assertRssRecencyLateCursorPlan,
  rssPendingCategoryRank: assertRssPendingCategoryRankPlan,
  searchCommunitiesEligibility: assertSearchCommunitiesEligibilityIsIndexed,
  searchCommunityMemberCandidates: assertSearchCommunityMemberCandidates,
  semanticPost: assertSemanticPostCandidatePlan,
  semanticRss: assertSemanticRssSearchPlan,
  semanticTopic: assertSemanticTopicSearchPlan,
  toolsSemanticTopic: assertToolsSemanticTopicSearchPlan,
  storyMemberPages: assertStoryMemberPagePlan,
  storyProjectionClaimCandidates: assertStoryProjectionClaimCandidates,
  universalTopicCandidates: result => assertCorePlanCheck('universalTopicCandidates', result),
  rssStateProjection: result => assertCorePlanCheck('rssStateProjection', result),
  rssTextCandidates: result => assertCorePlanCheck('rssTextCandidates', result),
  communityTextCandidates: result => assertCorePlanCheck('communityTextCandidates', result),
  usernamePrefixWalk: assertUsernamePrefixWalk,
  relationListingOrder: result => assertCorePlanCheck('relationListingOrder', result),
  entityRelationVotes: result => assertCorePlanCheck('entityRelationVotes', result),
  userRemovedPosts: result => assertCorePlanCheck('userRemovedPosts', result),
  topicImportAttempts: result => assertCorePlanCheck('topicImportAttempts', result),
}

export function assertCustomPlanCheck(name: string, result: ExplainResult): void {
  const check = customChecks[name]
  if (!check) throw new Error(`Unknown custom plan check: ${name}`)
  check(result)
}

export function isKnownCustomPlanCheck(name: string): boolean {
  return name in customChecks
}
