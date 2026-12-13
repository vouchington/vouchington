import type { PlanNode } from '@vouchington/explain-plan'

import { rssFeedItemsWorkMaxValues } from '@services/rss-feed-items/work-limits'

// The merge may leave one pending delivery in the other arm.
const shareDriverRows = rssFeedItemsWorkMaxValues.feed_inspected_row_cap + 1

// Maxima across both plan modes and passes in hosted run 46393219575 on 3f78a0c774.
export const RSS_FEED_PAGE_CEILINGS: Readonly<
  Record<string, readonly [driverRows: number, sharedBlocks: number]>
> = {
  'rss-feed-item-feed': [2_411, 131_848],
  'rss-feed-item-feed-after': [4_316, 170_832],
  'rss-feed-item-feed-follow-rss-feeds': [3_117, 98_042],
  'rss-feed-item-feed-follow-topics': [5_918, 149_393],
  'rss-feed-item-feed-sparse-source-filter': [3_117, 122_223],
  'rss-feed-item-feed-sparse-source-filter-after': [8_400, 327_280],
  // Sparse-follow fixtures use at most seven distinct item keys before cursor filtering.
  'rss-feed-item-feed-sparse-follows-follow-rss-feeds': [6, 400],
  'rss-feed-item-feed-sparse-follows-follow-topics': [7, 450],
  'rss-feed-item-feed-sparse-follows-any': [7, 450],
  'rss-feed-item-feed-sparse-follows-first': [7, 450],
  'rss-feed-item-feed-sparse-follows-after': [10, 250],
  'rss-feed-item-feed-related-posts': [10_000, 398_577],
  // Keep both pages within the same viewer's heavy-follow block budgets.
  'rss-feed-item-feed-share-backlog': [shareDriverRows, 6_423],
  'rss-feed-item-feed-share-backlog-after': [shareDriverRows, 3_431],
  'rss-feed-item-feed-heavy-follows': [307, 6_423],
  'rss-feed-item-feed-heavy-follows-after': [52, 3_431],
  'rss-feed-item-feed-heavy-follow-rss-feeds': [307, 5_141],
  'rss-feed-item-feed-heavy-follow-topics': [307, 5_591],
  'rss-feed-item-feed-heavy-all': [307, 6_421],
  'rss-feed-item-feed-heavy-story-skew': [10_000, 117_524],
  'rss-feed-item-feed-weekly-selective-text': [10_000, 40_052],
  'rss-feed-item-feed-hashtag-topic-filter': [9_915, 380_606],
  'rss-feed-item-feed-hashtag-topic-filter-after': [9_000, 338_558],
  'rss-feed-item-feed-1m': [307, 6_421],
  'rss-feed-item-feed-1m-after': [52, 3_429],
  'rss-feed-item-feed-1m-outside-window': [10_000, 40_052],
  'rss-feed-item-feed-1y': [307, 6_421],
  'rss-feed-item-feed-1y-after': [52, 3_429],
  'rss-feed-item-feed-1y-outside-window': [10_000, 40_052],
  'rss-feed-item-feed-all-time': [307, 6_421],
  'rss-feed-item-feed-all-time-after': [52, 3_429],
  'rss-feed-item-feed-all-time-outside-window': [10_000, 40_052],
  'rss-feed-item-feed-proxy-community-list-workload': [10_000, 40_054],
}

// The sparse strategy's bounded follow-link probe has its own startup cost.
const MAX_FOLLOW_WALK_PROBE_BLOCKS = 64

export function assertRssFeedPageBlocks(
  scenarioId: string,
  nodes: readonly PlanNode[],
  maxSharedBlocks: number,
): void {
  const probe = nodes.find(node => node['Subplan Name'] === 'CTE follow_walk')
  const probeBlocks =
    Number(probe?.['Shared Hit Blocks'] ?? 0) + Number(probe?.['Shared Read Blocks'] ?? 0)
  if (probeBlocks > MAX_FOLLOW_WALK_PROBE_BLOCKS)
    throw new Error(
      `${scenarioId} used ${probeBlocks} follow-walk probe blocks; expected at most ${MAX_FOLLOW_WALK_PROBE_BLOCKS}`,
    )
  const pageBlocks =
    Number(nodes[0]?.['Shared Hit Blocks'] ?? 0) +
    Number(nodes[0]?.['Shared Read Blocks'] ?? 0) -
    probeBlocks
  if (pageBlocks > maxSharedBlocks)
    throw new Error(
      `${scenarioId} used ${pageBlocks} shared blocks after the follow-walk probe; expected at most ${maxSharedBlocks}`,
    )
}
