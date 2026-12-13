import { processedRows, type ExplainResult, type PlanNode } from '@vouchington/explain-plan'
import { baseRelationName } from '../plan-nodes.mts'
import {
  assertRssFeedPageBlocks,
  RSS_FEED_PAGE_CEILINGS,
} from './rss-feed-page-workload-ceilings.mts'

export function checkShareWalk(result: ExplainResult, nodes: readonly PlanNode[]): void {
  if (!result.scenario_id?.startsWith('rss-feed-item-feed-share-backlog')) return
  const walks = nodes.filter(
    node => baseRelationName(node) === 'rss_feed_item_feed_shares' && processedRows(node) > 0,
  )
  const ordered = walks.every(node => {
    const index = String(node['Index Name'])
    const recipientOrder =
      index === 'idx_rss_feed_item_feed_shares__recipient__sort' ||
      index.endsWith('_recipient_user_id_sort_at_id_idx')
    return recipientOrder && /\brecipient_user_id = /.test(String(node['Index Cond']))
  })
  if (!walks.length || !ordered)
    throw new Error(`${result.name} must walk shares by recipient, sort_at and id`)
}

export function countDeliveryRows(nodes: readonly PlanNode[]): number {
  return nodes
    .filter(
      node =>
        (baseRelationName(node) === 'rss_feed_items' &&
          /^feed_item(?:_\d+)?$/.test(String(node['Alias']))) ||
        baseRelationName(node) === 'rss_feed_item_feed_shares',
    )
    .reduce((sum, node) => sum + processedRows(node), 0)
}

// Enforce work on both passes independently of the advisory plan-shape checks.
export function assertRssShareBacklogCost(scenarioId: string, nodes: readonly PlanNode[]): void {
  if (!scenarioId.startsWith('rss-feed-item-feed-share-backlog')) return
  const [maxRows, maxBlocks] = RSS_FEED_PAGE_CEILINGS[scenarioId]!
  const rows = countDeliveryRows(nodes)
  if (rows > maxRows)
    throw new Error(`${scenarioId} read ${rows} driver rows, expected at most ${maxRows}`)
  assertRssFeedPageBlocks(scenarioId, nodes, maxBlocks)
}
