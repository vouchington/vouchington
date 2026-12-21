import type { QueryOptions } from '@data-stores/psql/types'
import type { TopicMetrics } from './types.mts'
import { getTopicMetricsByAnyBatch } from './metrics-batch.mts'

export async function getTopicMetricsByAny(
  idOrSlug: string,
  options: QueryOptions = {},
): Promise<TopicMetrics | null> {
  const [metrics] = await getTopicMetricsByAnyBatch([idOrSlug], options)
  return metrics
}
