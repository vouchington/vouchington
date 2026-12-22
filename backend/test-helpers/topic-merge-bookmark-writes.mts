import type { TransactionQuery } from '@data-stores/psql'
import type { TopicMergeBookmarkTableName } from '../services/topics/merge-bookmark-writes.mts'

export type BookmarkEndpoints = [string, string]

export async function seedMergeBookmarks(
  query: TransactionQuery,
  table: TopicMergeBookmarkTableName,
  rows: BookmarkEndpoints[],
) {
  const subjects = rows.map(([subject]) => subject)
  const objects = rows.map(([, object]) => object)
  await query(
    `/* seedMergeBookmarks */ INSERT INTO ${table} (subject_id,object_id)
 SELECT * FROM unnest($1::uuid[], $2::uuid[])`,
    [subjects, objects],
  )
  return async () => {
    const result = await query<{ subject_id: string; object_id: string }>(
      `/* readMergeBookmarks */
 SELECT subject_id,object_id FROM ${table} WHERE subject_id = ANY($1::uuid[])`,
      [subjects],
    )
    return result.rows.map(row => [row.subject_id, row.object_id])
  }
}
