import { write } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import { getDeletedFollowPairs, type DeletedEntityRelation } from './deleted-relation-results.mts'
import type { DeletedFollowPair } from './enqueue-undo-follow-side-effects.mts'
import { evictOwnerMetricsAfterWrite } from './owner-metrics-eviction.mts'

export async function softDeleteUserFollowRelations(
  subjectUserId: string,
  objectUserIds: string[],
  options: QueryOptions = {},
): Promise<DeletedFollowPair[]> {
  if (objectUserIds.length === 0) return []

  const run = options.query ?? write
  const { rows } = await run<DeletedEntityRelation>(sql`/* softDeleteUserFollowRelations */
    UPDATE relation__user__follow__user
    SET deleted_at = NOW(), deleted_by_id = ${subjectUserId},
      outbound_activitypub_distributed_activity_id = NULL
    WHERE subject_id = ${subjectUserId}
      AND object_id = ANY(${objectUserIds}::uuid[])
      AND deleted_at IS NULL
    RETURNING subject_id, object_id, outbound_activitypub_follow_activity_id
  `)
  // Both profiles count this follow: following for the subject, followers for each object.
  await evictOwnerMetricsAfterWrite(
    options.query,
    'relation__user__follow__user',
    rows.flatMap(row => [row.subject_id, row.object_id]),
  )
  return getDeletedFollowPairs(rows)
}
