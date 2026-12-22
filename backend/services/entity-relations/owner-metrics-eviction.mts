import {
  registerPostCommitAction,
  type QueryExecutor,
  type TransactionQuery,
} from '@data-stores/psql'
import { invalidate } from '@services/entity-cache/invalidate'
import { entityRelationMetadatum } from './metadata.mts'

const userSidesByTable = new Map(
  entityRelationMetadatum.map(relation => [
    relation.table_name,
    { subject: relation.subject_type === 'user', object: relation.object_type === 'user' },
  ]),
)

const countedFollows = new Set([
  'relation__user__follow__user',
  'relation__user__follow__topic',
  'relation__user__follow__rss_feed',
])

/** Evict private totals for each user side after commit. Only counted follows also
 * change shared totals, including both following and followers for a user follow. */
export function evictOwnerMetricsAfterCommit(
  query: TransactionQuery,
  relationTable: string,
  changes: readonly { subject_id: string; object_id: string }[],
): void {
  const sides = userSidesByTable.get(relationTable)
  if (!sides || (!sides.subject && !sides.object) || changes.length === 0) return
  const userIds = changes.flatMap(change => [
    ...(sides.subject ? [change.subject_id] : []),
    ...(sides.object ? [change.object_id] : []),
  ])
  registerPostCommitAction(query, () => evictRelationMetrics(relationTable, userIds))
}

/** For direct writers: evicts after the caller's transaction commits, or now when there is none. */
export async function evictOwnerMetricsAfterWrite(
  query: QueryExecutor | undefined,
  relationTable: string,
  userIds: readonly string[],
): Promise<void> {
  if (userIds.length === 0) return
  if (query) registerPostCommitAction(query, () => evictRelationMetrics(relationTable, userIds))
  else await evictRelationMetrics(relationTable, userIds)
}

function evictRelationMetrics(table: string, userIds: readonly string[]): Promise<void> {
  return countedFollows.has(table)
    ? invalidate.profile_metrics_by_id(...userIds)
    : invalidate.owner_user_metrics(...userIds)
}
