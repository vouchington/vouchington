import { read, write } from '@data-stores/psql'
import { readKeysetPages } from '@data-stores/psql/keyset-pages'
import { normalizeKey } from '@ts-shared/utils/strings'
import type { EntityRelationMetadata } from '@services/entity-relations/metadata'
import { USER_BOOKMARK_TABLES } from './user-bookmark-tables.mts'

const BEFORE_FIRST_ID = '00000000-0000-0000-0000-000000000000'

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
  const prefix = `${relation.predicate}:`
  const name = relation.table_name
  const target = USER_BOOKMARK_TABLES.find(candidate => candidate.table === name)
  if (!target) throw new Error(`Unknown user bookmark table: ${relation.table_name}`)
  const pages = readKeysetPages<{ object_id: string }>({
    batchSize,
    // A backfill is complete: a row cap would mark a partial filter ready.
    maxRows: Number.POSITIVE_INFINITY,
    // The primary: a lagging replica could miss a bookmark whose add already failed.
    readPage: async (after, limit) => {
      const { rows } = await write<{ object_id: string }>(
        `/* bookmarkBloomBatchesFromDb */
          SELECT object_id
          FROM ${target.table}
          WHERE subject_id = $1
            AND object_id > $2::uuid
            AND deleted_at IS NULL
          ORDER BY object_id
          LIMIT $3
        `,
        [userId, after?.object_id ?? BEFORE_FIRST_ID, limit],
      )
      return rows
    },
  })
  for await (const page of pages) yield page.map(row => prefix + normalizeKey(row.object_id))
}
