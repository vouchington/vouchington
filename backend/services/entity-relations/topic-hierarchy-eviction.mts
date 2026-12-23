import { registerPostCommitAction, type QueryExecutor } from '@data-stores/psql'
import { invalidate } from '@services/entity-cache/invalidate'

/**
 * A topic page lists both ends of a parent edge, so evict every topic a written edge names, after
 * the caller's transaction commits. Other relation tables change no cached hierarchy.
 */
export async function evictTopicHierarchyAfterWrite(
  query: QueryExecutor | undefined,
  relationTable: string,
  topicIds: readonly string[],
): Promise<void> {
  if (relationTable !== 'relation__topic__parent__topic' || topicIds.length === 0) return
  const evict = () => invalidate.topic_hierarchy(...new Set(topicIds))
  if (query) registerPostCommitAction(query, evict)
  else await evict()
}
