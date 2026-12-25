import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function readTestCopyrightCachePurges(intentId: string) {
  const { rows } = await write<{
    id: string
    is_legal_removal: boolean
    attempt_count: number
    available_at: Date
    lease_expires_at: Date | null
    completed_at: Date | null
    last_error_message: string | null
  }>(sql`/* readTestCopyrightCachePurges */
    SELECT id, is_legal_removal, attempt_count, available_at, lease_expires_at, completed_at,
      last_error_message
    FROM copyright_notice_cache_purge_work_items
    WHERE copyright_notice_action_work_item_id = ${intentId}
    ORDER BY id
  `)
  return rows
}

/** Leaves a purge owed for an action intent, as an interrupted withhold would. */
export async function oweTestCopyrightCachePurge(intentId: string) {
  await write(sql`/* oweTestCopyrightCachePurge */
    INSERT INTO copyright_notice_cache_purge_work_items (
      copyright_notice_action_work_item_id,
      is_legal_removal
    )
    VALUES (${intentId}, true)
  `)
}

/** Makes an owed purge due since `availableAt`, as one waiting behind a long sweep would be. */
export async function backdateTestCopyrightCachePurge(purgeId: string, availableAt: Date) {
  await write(sql`/* backdateTestCopyrightCachePurge */
    UPDATE copyright_notice_cache_purge_work_items
    SET available_at = ${availableAt}
    WHERE id = ${purgeId}
  `)
}
