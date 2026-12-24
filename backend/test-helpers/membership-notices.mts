import { read } from '@data-stores/psql'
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
