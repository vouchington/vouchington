import { createAsyncGeneratorFromCursor, read } from '@data-stores/psql'
import { normalizeKey } from '@ts-shared/utils/strings'
import type { EntityRelationMetadata } from '@services/entity-relations/metadata'

type UserBookmarkRelationTable =
  | 'relation__user__save__post'
  | 'relation__user__follow__post'
  | 'relation__user__subscribe__post'
  | 'relation__user__hide__post'
  | 'relation__user__follow__topic'
  | 'relation__user__block__topic'
  | 'relation__user__mute__topic'
  | 'relation__user__dismiss_recommendation__topic'
  | 'relation__user__subscribe_posts__topic'
  | 'relation__user__subscribe_rss_feed_items__topic'
  | 'relation__user__follow__user'
  | 'relation__user__subscribe__user'
  | 'relation__user__mute__user'
  | 'relation__user__block__user'
  | 'relation__user__dismiss_recommendation__user'
  | 'relation__user__follow__rss_feed'
  | 'relation__user__subscribe__rss_feed'
  | 'relation__user__mute__rss_feed'
  | 'relation__user__save__rss_feed_item'
  | 'relation__user__hide__rss_feed_item'
  | 'relation__user__save__url'
  | 'relation__user__block__url_hostname'
  | 'relation__user__mute__url_hostname'
  | 'relation__user__save__community'
  | 'relation__user__proxy_follow__community'
  | 'relation__user__proxy_mute__community'

export async function getUserBookmarkRelationCount(
  userId: string,
  relation: EntityRelationMetadata,
): Promise<number> {
  const tableName = relation.table_name as UserBookmarkRelationTable
  const { rows } = await read(
    `/* getUserBookmarkRelationCount */
      SELECT COUNT(*)::bigint AS count
      FROM ${tableName}
      WHERE subject_id = $1
        AND deleted_at IS NULL
    `,
    [userId],
  )
  return Number(rows[0]?.count ?? 0)
}

export async function* bookmarkBloomBatchesFromDb(
  userId: string,
  relation: EntityRelationMetadata,
  batchSize: number,
): AsyncGenerator<string[]> {
  const batch: string[] = []
  const prefix = `${relation.predicate}:`
  const tableName = relation.table_name as UserBookmarkRelationTable
  for await (const row of createAsyncGeneratorFromCursor<{ object_id: string }>(
    `/* bookmarkBloomBatchesFromDb */
      SELECT object_id
      FROM ${tableName}
      WHERE subject_id = $1
        AND deleted_at IS NULL
    `,
    [userId],
    { batchSize },
  )) {
    batch.push(prefix + normalizeKey(row.object_id))
    if (batch.length >= batchSize) yield batch.splice(0, batchSize) // remainder stays in batch
  }

  if (batch.length > 0) yield batch
}
