import { write } from '@data-stores/psql'
import { invalidate } from '@services/entity-cache/invalidate'
import sql from 'sql-template-strings'
import createHttpError from 'http-errors'
import { currentUserCanManageCuratedAsides } from './authorization.mts'
import type { PrivateUser } from '@services/users/types'

export async function deleteCuratedItem(currentUser: PrivateUser, itemId: string): Promise<void> {
  if (!currentUserCanManageCuratedAsides(currentUser)) {
    throw createHttpError(403, 'Forbidden')
  }

  const { rows } = await write<{ aside_type: string }>(sql`/* deleteCuratedItem */
    UPDATE curated_aside_items
    SET deleted_at = CURRENT_TIMESTAMP
    WHERE id = ${itemId}
      AND deleted_at IS NULL
    RETURNING aside_type
  `)
  if (rows[0]) await invalidate.curated_aside_items(rows[0].aside_type)
}
