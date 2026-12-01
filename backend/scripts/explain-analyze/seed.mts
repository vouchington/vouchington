import { seedProfileLinksAtCapacity } from './seed-data/profile-links-at-cap.mts'
import { seedFinalExplainFixtures } from './seed-data/final-fixtures.mts'
import { seedIngestionRawPages } from './seed-data/ingestion-raw-pages.mts'
import { seedRelationVoteReads } from './seed-data/relation-vote-reads.mts'
import { cleanupPublicationScopePages } from './seed-data/publication-scope-cleanup.mts'
import { cleanupNotificationVisibility } from './seed-data/notification-visibility-cleanup.mts'
import { seedBloomReconciliation } from './seed-data/bloom-reconciliation.mts'
import { seedCommunitySearchFixtures } from './seed-data/community-search-fixtures.mts'
import { seedViewPostsAndUserImportApproval } from './seed-data/user-import-approval.mts'
import { seedPostCreationModerationBypass } from './seed-data/post-creation-moderation-bypass.mts'
import { seedFollowerDistributions } from './seed-data/follower-distributions.mts'
import {
  seedAnchorPostReviewTopicRating,
  seedCrawlChunks,
  seedCrawls,
  seedHostnameVoteAggregation,
  seedPostCategoryRelationVoteDensity,
  seedPostDataPointTopics,
  seedPostReviewTopicRatings,
  seedPostSlugs,
  seedProfileLinks,
  seedRelatedUrlPostRelations,
  seedTopicAliases,
  seedVoteAggregation,
  seedVotes,
} from './seed-data/engagement.mts'
import {
  INDIVIDUAL_CARD_SEED_COUNT,
  POINT_VALUATION_SEED_COUNT,
  SPENDING_CATEGORY_SEED_COUNT,
  seedEntityRelations,
  seedPublisherTypeRelation,
  seedSavedPostRelations,
  seedIndividualCards,
  seedPointValuations,
  seedSpendingCategories,
  seedRewardsProgramStatuses,
  REWARDS_PROGRAM_STATUS_SEED_COUNT,
  seedDisabledRssFeed,
  seedFollowPostRelations,
  seedFollowRelations,
  seedFollowRssFeedRelations,
  seedFollowTopicRelations,
  seedHeavyFollowRelations,
  seedHostnames,
  seedMuteBlockRelations,
  seedNotifications,
  seedPosts,
  seedRemoteFollowers,
  seedUserRemovedPlatformPosts,
  seedConversations,
  seedConversationPaginationRows,
  seedFriendRecommendation,
  seedPrioritizedReferralPrograms,
  seedRssFeedItemCategories,
  seedRssFeeds,
  seedSemanticRssFeedItems,
  seedSemanticTopics,
  seedStoryPostRelatedUrlProjection,
  seedTopicParentRelations,
  seedTopics,
  seedUrls,
  seedTopicImportAttempts,
  seedUsers,
  seedUserRoleLookups,
} from './seed-data/core.mts'
import { checkpointSeed, printRowCounts, runAnalyze } from './seed-data/maintenance.mts'
import { seedOAuthClientVerification } from './seed-data/oauth-client-verification.mts'
import { seedClassifierHumanVoteComparison } from './seed-data/classifier-human-vote-comparison.mts'
import { seedPostFeedShares } from './seed-data/post-feed-shares.mts'
import { seedAdminEmails } from './seed-data/admin-emails.mts'
import { buildSemanticPostIndex, seedSemanticPosts } from './seed-data/semantic-posts.mts'
import { seedHostnameCrawlSweeps } from './seed-data/hostname-crawl-sweeps.mts'
import {
  seedHostnameFlags,
  seedHostnameCacheInvalidationWork,
} from './seed-data/hostname-flags.mts'
import {
  seedBlocklistedDomains,
  seedCopyrightStaffEvidence,
  seedUserAgentStrings,
} from './seed-data/round-trip-shapes.mts'
import { seedTopHashtags } from './seed-data/top-hashtags.mts'
import { seedViewDrivenOAuth } from './seed-data/view-driven-oauth.mts'
import { seedViewDrivenIdentity } from './seed-data/view-driven-identity.mts'
import { write } from '@data-stores/psql'
import { refreshMaterializedView } from '@data-stores/psql/migration-runner/refresh-materialized-view'
import { refreshExplainMaterializedViews } from './seed-data/materialized-view-maintenance.mts'
import { RSS_FEED_SEED_COUNT, RSS_FEED_ITEM_SEED_COUNT } from './seed-data/common.mts'
import {
  seedMembershipRefunds,
  seedMemberships,
  seedMembershipProducts,
} from './seed-data/memberships.mts'
import { seedMembershipChange } from './seed-data/membership-changes.mts'
import { seedSharedLoaders } from './seed-data/shared-loaders.mts'
import { seedModerationReportContexts } from './seed-data/moderation-report-contexts.mts'
import { assertExplainSeedReady } from './seed-data/seed-preflight.mts'
import { seedImportRequestRetention } from './seed-data/import-request-retention.mts'
import { seedPostModerationRetention } from './seed-data/post-moderation-retention.mts'
import { seedCommentsAndDescendantDepth } from './seed-data/comment-descendant-depth.mts'
import { withLocalExplainLock } from './local-explain-lock.mts'
await withLocalExplainLock(async () => {
  await assertExplainSeedReady()
  await cleanupPublicationScopePages()
  await cleanupNotificationVisibility()
  await seedUsers(20_000)
  await seedUserRoleLookups()
  await seedAdminEmails()
  await seedTopicImportAttempts()
  await seedImportRequestRetention()
  await seedMembershipProducts()
  await seedMemberships()
  await seedMembershipChange()
  await seedMembershipRefunds()
  await checkpointSeed('memberships')
  await seedHostnames()
  await seedHostnameFlags()
  await seedHostnameCrawlSweeps()
  await seedBlocklistedDomains()
  await seedHostnameCacheInvalidationWork()
  await seedUserAgentStrings()
  await seedCopyrightStaffEvidence()
  await seedUrls()
  await seedTopics()
  await seedSemanticTopics()
  await seedIndividualCards(INDIVIDUAL_CARD_SEED_COUNT)
  await seedPointValuations(POINT_VALUATION_SEED_COUNT)
  await seedSpendingCategories(SPENDING_CATEGORY_SEED_COUNT)
  await seedRewardsProgramStatuses(REWARDS_PROGRAM_STATUS_SEED_COUNT)
  await seedTopicParentRelations(500)
  // Cohorts read committed users and write disjoint relations; global WAL samples cover both.
  await Promise.all([seedRemoteFollowers(), seedPosts(100_000)])
  await seedPostCreationModerationBypass()
  await seedPostModerationRetention()
  await seedSemanticPosts()
  await seedPostFeedShares()
  await seedUserRemovedPlatformPosts()
  await checkpointSeed('posts')
  await seedEntityRelations(50_000)
  await seedPublisherTypeRelation()
  await seedSavedPostRelations(5000)
  await seedFollowPostRelations(5000)
  await seedFollowRelations(10_000)
  await seedMuteBlockRelations(5000)
  await seedRssFeeds(RSS_FEED_SEED_COUNT, RSS_FEED_ITEM_SEED_COUNT)
  await seedSemanticRssFeedItems()
  await seedStoryPostRelatedUrlProjection()
  await seedDisabledRssFeed(2500)
  await seedRssFeedItemCategories(5000)
  await checkpointSeed('rss feeds')
  await seedModerationReportContexts()
  await seedFollowRssFeedRelations(2500)
  await seedFollowTopicRelations(2500)
  await seedHeavyFollowRelations()
  await seedCommentsAndDescendantDepth()
  await seedNotifications(2000)
  await seedConversations(500)
  await seedVotes(20_000, 5000)
  await seedVoteAggregation()
  await seedPostCategoryRelationVoteDensity()
  await seedHostnameVoteAggregation()
  await seedRelatedUrlPostRelations()
  await checkpointSeed('votes')
  await seedCrawls(500)
  await seedCrawlChunks(1500)
  await checkpointSeed('crawls')
  await seedPostSlugs(1000)
  await seedTopicAliases(2500)
  await seedSharedLoaders()
  await seedTopHashtags()
  await seedFollowerDistributions()
  await seedProfileLinks(1000)
  await seedProfileLinksAtCapacity()
  await seedCommunitySearchFixtures()
  await seedConversationPaginationRows(1000)
  await seedPostDataPointTopics(1000)
  await seedPostReviewTopicRatings(1000)
  await seedAnchorPostReviewTopicRating()
  await seedViewPostsAndUserImportApproval()
  await seedPrioritizedReferralPrograms()
  await seedFriendRecommendation()
  await seedIngestionRawPages()
  await seedBloomReconciliation()
  await checkpointSeed('final writes')
  await seedOAuthClientVerification()
  await seedViewDrivenOAuth()
  await seedViewDrivenIdentity()
  await seedClassifierHumanVoteComparison()
  await seedRelationVoteReads()
  await seedFinalExplainFixtures()
  await runAnalyze()
  // Scenarios rerun runAnalyze, so the one HNSW build follows the initial heap cleanup here.
  await buildSemanticPostIndex()
  await refreshExplainMaterializedViews(refreshMaterializedView, statement => write(statement))
  await printRowCounts()
  console.log('\nSeed complete.')
}).catch((err: unknown) => {
  console.error(err)
  process.exit(1)
})
process.exit(0)
