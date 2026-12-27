import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'

export type FollowerInfoForNotification = {
  referrer_user_id: string | null
}

export async function getFollowerInfoForNotification(
  followerId: string,
): Promise<FollowerInfoForNotification | null> {
  const { rows } = await read(sql`/* getFollowerInfoForNotification */
    SELECT referrer_user_id
    FROM users
    WHERE id = ${followerId}
    LIMIT 1
  `)

  const row = rows[0]
  if (!row) return null
  return {
    referrer_user_id: (row.referrer_user_id as string | null) ?? null,
  }
}
