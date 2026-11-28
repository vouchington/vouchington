import { read, type QueryExecutor } from '@data-stores/psql'
import { buildEmbeddingCtes } from '@modules/search-utils'
import sql from 'sql-template-strings'
import { executeTopicEmbeddingAnchorSearch } from './by-embedding-anchor.mts'

export async function searchTopicsByRssFeedItemEmbedding(
  rssFeedItemId: string,
  limit: number,
  query: QueryExecutor = read,
): Promise<{ id: string; name: string }[]> {
  const statement = sql`/* searchTopicsByRssFeedItemEmbedding */
    WITH `
  for (const cte of buildEmbeddingCtes({ similar_rss_feed_item_id: rssFeedItemId })) {
    statement.append(cte)
  }
  return executeTopicEmbeddingAnchorSearch(
    statement,
    'similar_rss_feed_item_embedding',
    limit,
    query,
  )
}
