import { createAsyncGeneratorFromCursor, read } from '@data-stores/psql'
import { normalizeKey } from '@ts-shared/utils/strings'
import type { EntityRelationMetadata } from '@services/entity-relations/metadata'
import { USER_BOOKMARK_TABLES } from './user-bookmark-tables.mts'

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
    // The primary: a lagging replica could miss a bookmark whose add already failed.
    { batchSize, readOnly: false },
  )) {
    batch.push(prefix + normalizeKey(row.object_id))
    if (batch.length >= batchSize) yield batch.splice(0, batchSize) // remainder stays in batch
  }

  if (batch.length > 0) yield batch
}
