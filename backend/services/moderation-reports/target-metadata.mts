import sql, { type SQLStatement } from 'sql-template-strings'
import { reportTargetContentSql, reportTargetLabelSql } from './target-content.mts'
import {
  reportAdminActionPathSql,
  reportTargetPathSql,
  reportTargetUserIdSql,
} from './target-paths.mts'

export type { ModerationReportTargetContent } from './target-content.mts'

export type ModerationReportStatusSqlAlias = 'mr' | 'r' | 'rc' | 'rr'

export function appendReportTargetColumns(
  query: SQLStatement,
  { includeAvailable = false, includeRemoval = false, omitUnpublishedCommunityPath = false } = {},
) {
  query.append(sql`
      `)
  query.append(reportTargetLabelSql())
  query.append(sql` AS target_label,
      `)
  query.append(reportTargetContentSql())
  query.append(sql` AS target_content,
      `)
  query.append(
    reportTargetPathSql({
      omitUnpublishedCommunityPath,
      communityPostNotApproved: alias => communityPostNotApprovedSql(alias),
    }),
  )
  query.append(sql` AS target_path,
      `)
  query.append(reportAdminActionPathSql())
  query.append(sql` AS admin_action_path,
      `)
  query.append(reportTargetUserIdSql())
  query.append(sql` AS target_user_id`)
  if (includeAvailable) {
    query.append(sql`,
      `)
    query.append(reportTargetAvailableSql())
    query.append(sql` AS target_available`)
  }
  if (includeRemoval) {
    query.append(sql`,
      EXISTS (SELECT 1 FROM community_post_reviews publication
        WHERE publication.post_id = target_post.id AND publication.unpublished_at IS NOT NULL
      ) AS removed_from_community`)
  }
}

export function reportTargetJoinsSql() {
  return sql`
    LEFT JOIN users target_user ON r.reported_user_id IS NOT NULL AND target_user.id = r.reported_user_id
    LEFT JOIN view_users_public target_user_profile ON target_user_profile.id = r.reported_user_id
    LEFT JOIN posts target_post ON r.post_id IS NOT NULL AND target_post.id = r.post_id
    LEFT JOIN LATERAL (
      SELECT slug
      FROM post_slugs
      WHERE post_id = target_post.id
      ORDER BY id DESC
      LIMIT 1
    ) target_post_slug ON true
    LEFT JOIN posts root_post ON r.post_id IS NOT NULL AND target_post.post_type = 'comment' AND root_post.id = target_post.root_post_id
    LEFT JOIN LATERAL (
      SELECT slug
      FROM post_slugs
      WHERE post_id = root_post.id
      ORDER BY id DESC
      LIMIT 1
    ) root_post_slug ON true
    LEFT JOIN url_hostnames target_hostname
      ON r.hostname_id IS NOT NULL AND target_hostname.id = r.hostname_id
    LEFT JOIN rss_feed_items target_rss_item
      ON r.rss_feed_item_id IS NOT NULL AND target_rss_item.id = r.rss_feed_item_id
  `
}

export function moderationReportsWithEntitySql(): SQLStatement {
  const statement = sql`(
    SELECT
      mr.*,
      `
  statement.append(moderationReportStatusSql('mr'))
  statement.append(sql` AS status,
      COALESCE(mr.post_id, mr.reported_user_id, mr.hostname_id, mr.rss_feed_item_id) AS entity_id,
      CASE
        WHEN mr.post_id IS NOT NULL AND mrp.post_type = 'comment' THEN 'comment'
        WHEN mr.post_id IS NOT NULL THEN 'post'
        WHEN mr.reported_user_id IS NOT NULL THEN 'user'
        WHEN mr.hostname_id IS NOT NULL THEN 'url_hostname'
        WHEN mr.rss_feed_item_id IS NOT NULL THEN 'rss_feed_item'
      END::moderation_report_entity_types AS entity_type
    FROM moderation_reports mr
    LEFT JOIN posts mrp ON mr.post_id IS NOT NULL AND mrp.id = mr.post_id
  )`)
  return statement
}

export function moderationReportStatusSql(alias: ModerationReportStatusSqlAlias): SQLStatement {
  return sql``.append(
    `CASE WHEN ${alias}.reviewed_at IS NULL THEN 'pending' ELSE ${alias}.resolution_action::text END`,
  )
}

export function reportTargetAvailableSql() {
  return sql`CASE
    WHEN r.reported_user_id IS NOT NULL THEN target_user.id IS NOT NULL AND target_user.deleted_at IS NULL
    WHEN r.post_id IS NOT NULL AND target_post.post_type = 'comment' THEN target_post.id IS NOT NULL AND target_post.deleted_at IS NULL
    WHEN r.post_id IS NOT NULL THEN target_post.id IS NOT NULL AND target_post.deleted_at IS NULL
    WHEN r.hostname_id IS NOT NULL THEN target_hostname.id IS NOT NULL
    WHEN r.rss_feed_item_id IS NOT NULL THEN target_rss_item.id IS NOT NULL AND target_rss_item.deleted_at IS NULL
    ELSE false
  END`
}

type PostAlias = 'target_post' | 'root_post'

export function communityPostApprovalPredicateSql(a: PostAlias, { allowUnpublished = false } = {}) {
  const publishedClause = allowUnpublished ? '' : ' AND cpr_vis.unpublished_at IS NULL'
  return sql``.append(
    `cpr_vis.community_id = ${a}.community_id AND cpr_vis.post_id = ${a}.id AND cpr_vis.approved_at IS NOT NULL AND cpr_vis.rejected_at IS NULL${publishedClause}`,
  )
}

export function communityPostNotApprovedSql(
  a: PostAlias,
  useKeyedProbe = false,
  allowUnpublished = false,
) {
  const [open, close] = useKeyedProbe ? ['(', ' LIMIT 1) IS NULL'] : ['NOT EXISTS (', ')']
  const from = 'SELECT 1 FROM community_post_reviews cpr_vis WHERE '
  return sql``
    .append(`(${a}.community_id IS NOT NULL AND ${open}${from}`)
    .append(communityPostApprovalPredicateSql(a, { allowUnpublished }))
    .append(`${close})`)
}

/**
 * True when the target is a non-public (followers-only/private) post/comment, or belongs
 * to a private community, or belongs to a community but is not yet approved — used to mask
 * target metadata, judgement, and moderation context from non-staff viewers on the GLOBAL
 * reports queue. (The per-community queue intentionally omits the private-community clause,
 * since members may see their own community's content.)
 * When `allowUnpublished` is true (used for a reporter's own report history), a public-community
 * post that was approved and later unpublished by a moderator keeps its title visible so the
 * reporter can identify what they reported.
 * Requires the joins from `reportTargetJoinsSql()` (target_post, root_post).
 */
export function reportTargetIsRestrictedSql({
  useKeyedReviewProbe = false,
  allowUnpublished = false,
} = {}) {
  const stmt = sql`CASE
    WHEN target_post.id IS NOT NULL AND target_post.deleted_at IS NULL AND target_post.approved_at IS NULL THEN true
    WHEN r.post_id IS NOT NULL AND target_post.post_type = 'comment' THEN (
      root_post.broadcast <> 'everyone' OR root_post.privacy <> 'public'
      OR EXISTS(SELECT 1 FROM communities c WHERE c.id = root_post.community_id AND c.visibility = 'private')
      OR `
  stmt.append(communityPostNotApprovedSql('root_post', useKeyedReviewProbe, allowUnpublished))
  stmt.append(sql`
    )
    WHEN r.post_id IS NOT NULL THEN (
      target_post.broadcast <> 'everyone' OR target_post.privacy <> 'public'
      OR EXISTS(SELECT 1 FROM communities c WHERE c.id = target_post.community_id AND c.visibility = 'private')
      OR `)
  stmt.append(communityPostNotApprovedSql('target_post', useKeyedReviewProbe, allowUnpublished))
  stmt.append(sql`
    )
    ELSE false
  END`)
  return stmt
}
