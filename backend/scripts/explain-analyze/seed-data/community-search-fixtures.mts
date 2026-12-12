import { read } from '@data-stores/psql'
import { seedCommunityAgentPromptPages } from './community-agent-prompt-pages.mts'
import { seedCommunityMembershipCaps } from './community-membership-caps.mts'
import { seedPrivateSearchCommunity } from './community-search-exclusions.mts'
import {
  seedNonListCommunities,
  seedRemovedCommunityMemberNoise,
} from './community-search-noise.mts'
import {
  seedCommunities,
  seedCommunityListItemTopic,
  seedCommunityPosts,
  seedCommunityProxyFollowsAndMutes,
  seedTrendingCommunityPostIds,
} from './engagement.mts'
import { seedViewDrivenCommunityPosts } from './view-driven-community-posts.mts'
import { seedViewDrivenLists } from './view-driven-lists.mts'
import { seedViewDrivenPrompts } from './view-driven-prompts.mts'
import { seedModerationSummaryRecipient } from './view-driven-reads.mts'
import { seedCommunityHotPosts } from './community-hot.mts'

export async function getCommunityMemberRankingTail(): Promise<{ id: string; score: number }[]> {
  const { rows } = await read<{ id: string; score: number }>(
    `/* communitySearchFixtureTail */
    SELECT counts.community_id AS id, counts.discovery_score AS score
    FROM mv_community_search_counts counts
    JOIN communities c ON c.id = counts.community_id
    WHERE c.deleted_at IS NULL AND c.visibility = 'public'
    ORDER BY counts.discovery_score ASC, counts.community_id ASC LIMIT 2`,
  )
  return rows
}

export async function seedCommunitySearchFixtures() {
  await seedCommunityMembershipCaps()
  await seedCommunityAgentPromptPages()
  await seedCommunities(5, 200)
  await seedRemovedCommunityMemberNoise()
  await seedModerationSummaryRecipient()
  await seedViewDrivenLists()
  await seedViewDrivenPrompts()
  await seedNonListCommunities()
  await seedPrivateSearchCommunity()
  await seedCommunityListItemTopic()
  await seedCommunityPosts()
  await seedTrendingCommunityPostIds()
  await seedViewDrivenCommunityPosts()
  await seedCommunityHotPosts()
  await seedCommunityProxyFollowsAndMutes()
}
