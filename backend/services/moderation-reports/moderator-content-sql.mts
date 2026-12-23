import sql, { type SQLStatement } from 'sql-template-strings'
import { isAdminUser } from '@services/users/authorization'
import type { PrivateUser } from '@services/users/types'

/**
 * The one rule for "this user is a moderator of this community": an active `community_members` row
 * with role `owner` or `moderator`. Every moderator-authored-content site (staff flag, candidate
 * filter, resolution context, both community queues) builds from it so a role or `removed_at`
 * change lands in one place. `member` is the table alias; `communityId` and `userId` are SQL
 * expressions (columns or bound parameters).
 */
export function moderatorMembershipSql(
  member: string,
  communityId: SQLStatement,
  userId: SQLStatement,
): SQLStatement {
  return sql``
    .append(`${member}.community_id = `)
    .append(communityId)
    .append(` AND ${member}.user_id = `)
    .append(userId)
    .append(` AND ${member}.role IN ('owner', 'moderator') AND ${member}.removed_at IS NULL`)
}

/**
 * True when the reported post or comment was written by a moderator (owner or moderator) of the community it belongs to.
 * Requires the joins from `reportTargetJoinsSql()` (target_post, root_post). User, hostname and
 * RSS targets are never flagged. The community queue hides these reports from that moderator and the
 * staff queue marks them, both from this one rule. A caller that shows the result must also apply
 * the anonymous author rule, as listClusteredModerationReports does.
 */
export function reportAboutCommunityModeratorSql(): SQLStatement {
  return sql`(r.post_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM community_members moderator_member
    WHERE `.append(
    moderatorMembershipSql(
      'moderator_member',
      sql`COALESCE(target_post.community_id, root_post.community_id)`,
      sql`target_post.created_by_id`,
    ),
  ).append(sql`
  ))`)
}

/**
 * The same rule over the cluster candidates, applied before the page limit. Matching an anonymous
 * post narrows down its author, so only administrators and the author get such a match.
 */
export function candidateAboutCommunityModeratorSql(viewer?: PrivateUser | null): SQLStatement {
  const authorOnly =
    viewer && isAdminUser(viewer)
      ? sql``
      : sql` AND (moderator_target.is_anonymous IS NOT TRUE OR moderator_target.created_by_id = ${viewer?.id ?? null})`
  return sql` AND c.post_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM posts moderator_target
    LEFT JOIN posts moderator_root
      ON moderator_target.post_type = 'comment' AND moderator_root.id = moderator_target.root_post_id
    JOIN community_members moderator_member
      ON `
    .append(
      moderatorMembershipSql(
        'moderator_member',
        sql`COALESCE(moderator_target.community_id, moderator_root.community_id)`,
        sql`moderator_target.created_by_id`,
      ),
    )
    .append(sql`
    WHERE moderator_target.id = c.post_id`)
    .append(authorOnly).append(sql`
  )`)
}
