import sql, { type SQLStatement } from 'sql-template-strings'
import type { PrivateUser } from '@services/users/types'

/** The caller may skip the membership probe when its candidate CTE already requires it. */
export function buildCommunitySearchVisibility(
  viewer: PrivateUser | null | undefined,
  membershipKnown = false,
): SQLStatement {
  if (viewer?.roles.includes('administrator')) return sql``
  if (!viewer) return sql` AND c.visibility = 'public'`

  const checkMembership = membershipKnown
    ? sql``
    : sql`EXISTS (
        SELECT 1 FROM community_members cm
        WHERE cm.community_id = c.id AND cm.user_id = ${viewer.id} AND cm.removed_at IS NULL
      ) AND `
  return sql` AND (c.visibility = 'public' OR (`.append(checkMembership).append(sql`
    NOT EXISTS (
      SELECT 1 FROM community_bans ban
      WHERE ban.community_id = c.id AND ban.user_id = ${viewer.id}
        AND ban.lifted_at IS NULL
        AND COALESCE(ban.expires_at, 'infinity'::timestamptz) > CURRENT_TIMESTAMP
    )))`)
}
