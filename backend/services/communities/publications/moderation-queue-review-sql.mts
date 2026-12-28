import sql, { type SQLStatement } from 'sql-template-strings'
import {
  AUTOMOD_HOLD_COLUMN,
  moderatorReviewVersionSql,
  rejectionReasonVisibleSql,
} from './get.mts'
import type { CommunityModerationQueuePage } from './moderation-queue-cursor.mts'

/** Pre-publication reviews: posts waiting for a moderator decision, held posts included. */
export function buildCommunityReviewQueueQuery(
  communityId: string,
  page: CommunityModerationQueuePage,
) {
  return buildCommunityPostQueueQuery(
    page,
    sql`
    WHERE cpr.community_id = ${communityId}
      AND cpr.approved_at IS NULL
      AND cpr.rejected_at IS NULL
      AND cpr.unpublished_at IS NULL
      AND rp.deleted_at IS NULL
  `,
  )
}

function buildCommunityPostQueueQuery(page: CommunityModerationQueuePage, where: SQLStatement) {
  const postPath = `'/' || CASE rp.post_type
        WHEN 'story' THEN 'story'
        WHEN 'review' THEN 'review'
        WHEN 'article' THEN 'article'
        WHEN 'blog_post' THEN 'blog-post'
        WHEN 'experience' THEN 'experience'
        WHEN 'link' THEN 'link'
        ELSE 'discussion'
      END || '/' || ps.slug`
  const query = sql``
  query
    .append(`/* searchCommunityModerationQueue:reviews */
    SELECT
      cpr.post_id AS id,
      cpr.queued_at AS created_at,
      to_char(
        cpr.queued_at AT TIME ZONE 'UTC',
        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
      ) AS cursor_created_at,
      NULL::timestamptz AS reviewed_at,
      NULL::uuid AS reporter_user_id,
      NULL::text AS reporter_username,
      NULL::text AS reporter_display_name,
      NULL::boolean AS reporter_is_deleted,
      'post'::moderation_report_entity_types AS entity_type,
      cpr.post_id AS entity_id,
      COALESCE(
        NULLIF(BTRIM(rp.title), ''),
        ps.slug,
        NULLIF(BTRIM(LEFT(rp.markdown, 80)), ''),
        'post'
      ) AS target_label,
      CASE WHEN NULLIF(BTRIM(rp.title), '') IS NOT NULL THEN jsonb_build_object(
        'kind', 'post',
        'text', rp.title,
        'declared_language', rp.declared_language,
        'lingua_rs_detected_language', rp.lingua_rs_detected_language
      ) ELSE NULL END AS target_content,
      ${postPath} AS target_path,
      ${postPath} AS admin_action_path,
      rp.created_by_id AS target_user_id,
      (rp.id IS NOT NULL AND rp.deleted_at IS NULL) AS target_available,
      NULL::moderation_report_reasons AS reason,
      NULL::text AS note,
      'pending'::text AS status,
      NULL::uuid AS resolved_by_id,
      NULL::text AS resolver_username,
      NULL::text AS resolver_display_name,
      NULL::boolean AS resolver_is_deleted,
      0::integer AS report_count,
      0::integer AS cursor_report_count,
      0::integer AS cursor_severity_rank,
      false AS automatic_judgement_enabled,
      (rp.broadcast <> 'everyone' OR rp.privacy <> 'public') AS target_is_restricted,
      rp.is_anonymous AS target_is_anonymous,
      `)
    .append(AUTOMOD_HOLD_COLUMN)
    .append(`,
      `)
    .append(rejectionReasonVisibleSql('rp', 'cpr'))
    .append(' AS rejection_reason_visible, ')
    .append(moderatorReviewVersionSql('rp', 'cpr')).append(` AS review_version,
      (SELECT link.url FROM urls link WHERE link.id = rp.url_id) AS link_url,
      'community_review'::text AS queue_source
    FROM community_post_reviews cpr
    JOIN posts rp ON rp.id = cpr.post_id
    LEFT JOIN LATERAL (
      SELECT slug FROM post_slugs
      WHERE post_id = rp.id
      ORDER BY id DESC
      LIMIT 1
    ) ps ON true
  `)
  query.append(where)
  if (page.after) {
    const { afterCreatedAt, afterId } = page.after
    query
      .append(` AND (cpr.queued_at, cpr.post_id) < `)
      .append(sql`(${afterCreatedAt}::timestamptz, ${afterId}::uuid)`)
  }
  return query
    .append(` ORDER BY cpr.queued_at DESC, cpr.post_id DESC`)
    .append(sql` LIMIT ${page.limit}`)
}
