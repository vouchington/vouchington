import { read, type QueryExecutor } from '@data-stores/psql'
import { buildEmbeddingCtes } from '@modules/search-utils'
import sql from 'sql-template-strings'
import { executeTopicEmbeddingAnchorSearch } from './by-embedding-anchor.mts'

export async function searchTopicsByPostEmbedding(
  postId: string,
  limit: number,
  query: QueryExecutor = read,
): Promise<{ id: string; name: string }[]> {
  const statement = sql`/* searchTopicsByPostEmbedding */
    WITH `
  for (const cte of buildEmbeddingCtes({ similar_post_id: postId })) {
    statement.append(cte)
  }
  return executeTopicEmbeddingAnchorSearch(statement, 'similar_post_embedding', limit, query)
}
