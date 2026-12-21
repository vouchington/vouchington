import { createAsyncGeneratorFromCursor, read } from '@data-stores/psql'
import { normalizeKey } from '@ts-shared/utils/strings'
import type { EntityRelationMetadata } from '@services/entity-relations/metadata'

const USER_BOOKMARK_TABLES = [
  { table: 'relation__user__save__post' },
  { table: 'relation__user__follow__post' },
  { table: 'relation__user__subscribe__post' },
  { table: 'relation__user__hide__post' },
  { table: 'relation__user__follow__experience_series' },
  { table: 'relation__user__subscribe__experience_series' },
  { table: 'relation__user__follow__topic' },
  { table: 'relation__user__block__topic' },
  { table: 'relation__user__mute__topic' },
  { table: 'relation__user__dismiss_recommendation__topic' },
  { table: 'relation__user__subscribe_posts__topic' },
  { table: 'relation__user__subscribe_rss_feed_items__topic' },
  { table: 'relation__user__follow__user' },
  { table: 'relation__user__subscribe__user' },
  { table: 'relation__user__mute__user' },
  { table: 'relation__user__block__user' },
  { table: 'relation__user__dismiss_recommendation__user' },
  { table: 'relation__user__follow__rss_feed' },
  { table: 'relation__user__subscribe__rss_feed' },
  { table: 'relation__user__mute__rss_feed' },
  { table: 'relation__user__save__rss_feed_item' },
  { table: 'relation__user__hide__rss_feed_item' },
  { table: 'relation__user__save__url' },
  { table: 'relation__user__block__url_hostname' },
  { table: 'relation__user__mute__url_hostname' },
  { table: 'relation__user__save__community' },
  { table: 'relation__user__proxy_follow__community' },
  { table: 'relation__user__proxy_mute__community' },
] as const

export async function getUserBookmarkRelationCount(
  userId: string,
  relation: EntityRelationMetadata,
): Promise<number> {
  const name = relation.table_name
  const target = USER_BOOKMARK_TABLES.find(candidate => candidate.table === name)
  if (!target) throw new Error(`Unknown user bookmark table: ${relation.table_name}`)
  const { rows } = await read(
    `/* getUserBookmarkRelationCount */
      SELECT COUNT(*)::bigint AS count
      FROM ${target.table}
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
  const name = relation.table_name
  const target = USER_BOOKMARK_TABLES.find(candidate => candidate.table === name)
  if (!target) throw new Error(`Unknown user bookmark table: ${relation.table_name}`)
  for await (const row of createAsyncGeneratorFromCursor<{ object_id: string }>(
    `/* bookmarkBloomBatchesFromDb */
      SELECT object_id
      FROM ${target.table}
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
