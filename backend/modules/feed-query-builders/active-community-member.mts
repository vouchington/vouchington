import sql, { type SQLStatement } from 'sql-template-strings'

/**
 * A live membership without an active ban, for a `community_members member` row. A ban normally
 * removes the membership; this also excludes a ban whose membership row is still live.
 *
 * Post readers run this on the replica, so a new ban applies once the replica catches up. See
 * "Accepted visibility limits" in docs/overview/architecture/feeds.md.
 */
export function buildActiveCommunityMemberClause(): SQLStatement {
  return sql`member.removed_at IS NULL AND `.append(
    buildNoActiveCommunityBanClause(sql`member.community_id`, sql`member.user_id`),
  )
}

export function buildNoActiveCommunityBanClause(
  communityId: SQLStatement,
  userId: SQLStatement,
): SQLStatement {
  return sql`NOT EXISTS (
      SELECT 1 FROM community_bans ban
      WHERE ban.community_id = `
    .append(communityId)
    .append(sql` AND ban.user_id = `)
    .append(userId).append(sql`
        AND ban.lifted_at IS NULL
        AND COALESCE(ban.expires_at, 'infinity'::timestamptz) > CURRENT_TIMESTAMP
    )`)
}
