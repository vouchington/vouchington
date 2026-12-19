import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'

/**
 * Whether search engines may index this user's profile. Matches the users sitemap family
 * (`buildUsersQuery` in `@services/sitemaps`): a suspension excludes discovery, not the direct link.
 */
export async function isUserSearchIndexable(userId: string): Promise<boolean> {
  const { rows } = await read(sql`/* isUserSearchIndexable */
    SELECT 1
    FROM users
    WHERE id = ${userId}
      AND deleted_at IS NULL
      AND username IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM user_suspensions us
        WHERE us.user_id = users.id AND us.lifted_at IS NULL
      )
  `)
  return rows.length > 0
}
