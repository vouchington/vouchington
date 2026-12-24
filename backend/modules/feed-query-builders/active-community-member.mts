import sql, { type SQLStatement } from 'sql-template-strings'

/**
 * A live membership without an active ban, for a `community_members member` row. A ban normally
 * removes the membership; this also excludes a ban whose membership row is still live.
 *
 * Post readers run this on the replica, so a new ban applies once the replica catches up. See
 * "Accepted visibility limits" in docs/overview/architecture/feeds.md.
 */
export function buildActiveCommunityMemberClause(): SQLStatement {
  return sql`member.removed_at IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM community_bans ban
      WHERE ban.community_id = member.community_id AND ban.user_id = member.user_id
        AND ban.lifted_at IS NULL
        AND COALESCE(ban.expires_at, 'infinity'::timestamptz) > CURRENT_TIMESTAMP
    )`
}
