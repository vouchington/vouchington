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

/**
 * After the relation write commits, evicts the owner-view profile metrics of every user on either
 * side of a changed row. A user's follows, followers, saves, hides, mutes and blocks all feed the
 * counts and private counts an owner sees, so every user relation write evicts; the entry refills
 * on the owner's next read.
 */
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
  registerPostCommitAction(query, () => invalidate.owner_user_metrics(...userIds))
}

/** For direct writers: evicts after the caller's transaction commits, or now when there is none. */
export async function evictOwnerMetricsAfterWrite(
  query: QueryExecutor | undefined,
  userIds: readonly string[],
): Promise<void> {
  if (userIds.length === 0) return
  if (query) registerPostCommitAction(query, () => invalidate.owner_user_metrics(...userIds))
  else await invalidate.owner_user_metrics(...userIds)
}
