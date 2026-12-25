import { read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function readTestNotificationsForUser(userId: string) {
  const { rows } = await read<{
    kind: string
    params: Record<string, unknown>
    target_path: string | null
  }>(sql`/* readTestNotificationsForUser */
    SELECT kind, params, target_path FROM notifications
    WHERE user_id = ${userId}
    ORDER BY id
  `)
  return rows
}

export async function readTestMembershipBindingId(userId: string): Promise<string> {
  const { rows } = await read<{ id: string }>(sql`/* readTestMembershipBindingId */
    SELECT id FROM membership_lineage_bindings
    WHERE user_id = ${userId}
    ORDER BY id DESC
    LIMIT 1
  `)
  return rows[0]!.id
}

export async function softDeleteTestNoticeRecipient(userId: string): Promise<void> {
  await write(sql`/* softDeleteTestNoticeRecipient */
    UPDATE users SET deleted_at = CURRENT_TIMESTAMP WHERE id = ${userId}
  `)
}
