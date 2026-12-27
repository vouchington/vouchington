import sql from 'sql-template-strings'

export type ModerationReportTargetContent = {
  kind: 'post' | 'comment'
  text: string
  preview?: {
    text: string
    truncated: boolean
    declared_language: string | null
    lingua_rs_detected_language: string | null
  }
  declared_language: string | null
  lingua_rs_detected_language: string | null
}

export function reportTargetLabelSql() {
  return sql`CASE
    WHEN r.reported_user_id IS NOT NULL THEN COALESCE(NULLIF(BTRIM(target_user_profile.verified_display_name), ''), target_user_profile.username, r.entity_type::text)
    WHEN r.post_id IS NOT NULL AND target_post.post_type = 'comment' THEN COALESCE(NULLIF(BTRIM(root_post.title), ''), NULLIF(BTRIM(LEFT(target_post.markdown, 80)), ''), r.entity_type::text)
    WHEN r.post_id IS NOT NULL THEN COALESCE(NULLIF(BTRIM(target_post.title), ''), target_post_slug.slug, NULLIF(BTRIM(LEFT(target_post.markdown, 80)), ''), r.entity_type::text)
    WHEN r.hostname_id IS NOT NULL THEN COALESCE(target_hostname.hostname, r.entity_type::text)
    WHEN r.rss_feed_item_id IS NOT NULL THEN COALESCE(NULLIF(BTRIM(target_rss_item.data->>'title'), ''), NULLIF(BTRIM(target_rss_item.data->>'url'), ''), r.entity_type::text)
    ELSE r.entity_type::text
  END`
}

export function reportTargetContentSql(includePreview = false) {
  const content = sql`CASE
    WHEN r.post_id IS NOT NULL AND target_post.post_type = 'comment' AND NULLIF(BTRIM(root_post.title), '') IS NOT NULL
      THEN jsonb_build_object(
        'kind', 'comment',
        'text', root_post.title,
        'declared_language', root_post.declared_language,
        'lingua_rs_detected_language', root_post.lingua_rs_detected_language
      )
    WHEN r.post_id IS NOT NULL AND NULLIF(BTRIM(target_post.title), '') IS NOT NULL
      THEN jsonb_build_object(
        'kind', 'post',
        'text', target_post.title,
        'declared_language', target_post.declared_language,
        'lingua_rs_detected_language', target_post.lingua_rs_detected_language
      )
    ELSE NULL
  END`
  if (!includePreview) return content
  // Untitled posts and replies still have a body. Keep the existing fallback link label.
  return sql`COALESCE(`.append(content).append(sql`,
    CASE WHEN r.post_id IS NOT NULL AND target_post.deleted_at IS NULL
      AND NULLIF(target_post.markdown, '') IS NOT NULL THEN jsonb_build_object(
        'kind', r.entity_type,
        'text', '',
        'declared_language', NULL,
        'lingua_rs_detected_language', NULL
      )
    END
  ) || CASE
    WHEN target_post.deleted_at IS NULL AND NULLIF(target_post.markdown, '') IS NOT NULL
      THEN jsonb_build_object('preview', jsonb_build_object(
        'declared_language', target_post.declared_language,
        'lingua_rs_detected_language', target_post.lingua_rs_detected_language,
        'text', LEFT(target_post.markdown, 500),
        'truncated', SUBSTRING(target_post.markdown FROM 501 FOR 1) <> ''
      ))
    ELSE '{}'::jsonb
  END`)
}
