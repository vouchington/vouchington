import type { QueryOptions } from '@data-stores/psql/types'
import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { decodeUuidCursor, encodeCursor, isSimpleCursor } from '@modules/pagination'
import { getMinUUIDv7ForParentHistory } from '@modules/utils/ids'
import type { ReferralClickLogEntry } from '@voucha/types/entities/referral-click-log'
import type { PublicUser } from '@voucha/types/entities/user'

export async function getReferralClickLog(
  referrerId: string,
  options: QueryOptions & { after?: string; limit?: number } = {},
): Promise<{
  results: Array<{ __entity_type: 'referral_click_log'; id: string }>
  clicks: Record<string, ReferralClickLogEntry>
  users: Record<string, PublicUser>
  page_info: { has_next_page: boolean; start_cursor: string | null; end_cursor: string | null }
}> {
  const limit = Math.min(Math.max(options?.limit ?? 25, 1), 100)
  let afterId: string | undefined

  if (options?.after) {
    const cursor = decodeUuidCursor(options.after, isSimpleCursor, 'Invalid cursor format')
    afterId = cursor.id
  }

  // ast-grep-ignore: backend-no-stored-role-read -- describes another account in a report
  const query = sql`/* getReferralClickLog */
    SELECT
      sra.id,
      sra.landing_url,
      sra.signed_up_at,
      sra.user_id,
      sra.created_at,
      users.id AS user__id,
      users.username AS user__username,
      users.profile_image_id AS user__profile_image_id,
      (SELECT account_type FROM view_embedded_users e WHERE e.id = users.id) AS user__account_type,
      (
        SELECT COALESCE(ARRAY_AGG(user_role_types.slug), ARRAY[]::TEXT[])
        FROM user_roles
        LEFT JOIN user_role_types ON user_role_types.id = user_roles.role_type_id
        WHERE user_roles.user_id = users.id
      ) AS user__roles
    FROM session_referral_attributions sra
    LEFT JOIN users ON users.id = sra.user_id
      AND users.deleted_at IS NULL
    WHERE sra.referrer_user_id = ${referrerId}
      AND sra.id >= ${getMinUUIDv7ForParentHistory(referrerId)}::uuid
  `

  if (afterId) {
    query.append(sql` AND sra.id < ${afterId}`)
  }

  query.append(sql`
    ORDER BY sra.id DESC
    LIMIT ${limit + 1}
  `)

  const { rows } = await read(query, options)
  const inspectedRows = rows.slice(0, limit)
  const hasNextPage = rows.length > limit

  const results: Array<{ __entity_type: 'referral_click_log'; id: string }> = []
  const clicks: Record<string, ReferralClickLogEntry> = {}
  const users: Record<string, PublicUser> = {}

  for (const row of inspectedRows) {
    const id = row.id as string
    results.push({ __entity_type: 'referral_click_log', id })
    clicks[id] = {
      __entity_type: 'referral_click_log',
      id,
      landing_url: (row.landing_url as string | null) ?? null,
      signed_up_at: (row.signed_up_at as Date | null) ?? null,
      user_id: (row.user_id as string | null) ?? null,
      created_at: row.created_at as Date,
    }
    if (row.user__id) {
      const userId = row.user__id as string
      users[userId] = {
        __entity_type: 'user',
        account_type: row.user__account_type as PublicUser['account_type'],
        id: userId,
        username: (row.user__username as string | undefined) ?? undefined,
        roles: [],
        profile_image_id: (row.user__profile_image_id as string | null) ?? null,
      }
    }
  }

  return {
    results,
    clicks,
    users,
    page_info: {
      has_next_page: hasNextPage,
      start_cursor: results[0] ? encodeCursor({ id: results[0].id }) : null,
      end_cursor:
        hasNextPage && inspectedRows.at(-1)
          ? encodeCursor({ id: inspectedRows.at(-1)!.id as string })
          : null,
    },
  }
}
