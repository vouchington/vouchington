import { seedUrlVouches } from './url-vouches.mts'
import { seedIneligibleCollectionPages } from './ineligible-collection-pages.mts'
import { seedLandingPageCandidates } from './landing-page-candidates.mts'
import { seedSessionLimits } from './session-limits.mts'
import { seedUploadCleanup } from './upload-cleanup.mts'
import { seedRssFeedWeeklyWorkload } from './rss-feed-weekly-workload.mts'
import { seedRssFeedSparseFollows } from './rss-feed-sparse-follows.mts'
import { seedRssFeedWeeklyProxy } from './rss-feed-weekly-proxy.mts'
import { seedCommunitySearchTrending } from './community-search-trending.mts'
import { seedCommunityBanPages } from './community-ban-pages.mts'
import { seedCopyrightAssociationBackgroundNotices } from './admin-review-and-guest-reads.mts'

/** Finish the standalone workload cohorts before the seed runner analyzes every relation. */
export async function seedFinalExplainFixtures(): Promise<void> {
  await seedUploadCleanup()
  await seedUrlVouches()
  await seedLandingPageCandidates()
  await seedSessionLimits()
  await seedIneligibleCollectionPages()
  await seedRssFeedWeeklyWorkload()
  await seedRssFeedSparseFollows()
  await seedRssFeedWeeklyProxy()
  await seedCommunitySearchTrending()
  await seedCommunityBanPages()
  await seedCopyrightAssociationBackgroundNotices()
}
