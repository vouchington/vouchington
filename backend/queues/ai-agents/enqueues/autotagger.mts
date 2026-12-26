import type { JobOptions } from 'glide-mq'
import { replicaReadJobOptions } from '@data-stores/valkey-glide-mq/replica-read-jobs'
import onError from '@modules/on-error'
import { trackJobEnqueue } from '@services/analytics'
import { AI_AGENTS_QUEUE_NAME, AI_AGENTS_DEFAULTS, AGENT_PRIORITY } from '../config.mts'
import { ai_agents } from '../queues.mts'
import type { AIAgentJobPayloads } from '../types.mts'

export function enqueueBulkAutotaggerRssFeedItems(
  items: Array<{ rss_feed_item_id: string }>,
): void {
  if (items.length === 0) return
  const jobs = items.map(item => ({
    name: 'autotagger-rss-feed-item' as const,
    data: {
      rss_feed_item_id: item.rss_feed_item_id,
    } satisfies AIAgentJobPayloads['autotagger-rss-feed-item'],
    opts: {
      ...replicaReadJobOptions(),
      removeOnComplete: AI_AGENTS_DEFAULTS.removeOnComplete,
      removeOnFail: AI_AGENTS_DEFAULTS.removeOnFail,
      priority: AGENT_PRIORITY['autotagger-rss-feed-item'],
      deduplication: {
        id: `autotagger_rss_feed_item_${item.rss_feed_item_id}`,
        mode: 'debounce' as const,
      },
    } satisfies JobOptions,
  }))
  ai_agents.addBulk(jobs).catch(onError)
  trackJobEnqueue(AI_AGENTS_QUEUE_NAME, 'autotagger-rss-feed-item', items.length)
}
