import sql, { type SQLStatement } from 'sql-template-strings'

export function flagLabelQuery(ids: string[]): SQLStatement {
  const prefix = sql`/* attachIntegrityFlagEntityLabels */
    SELECT f.id,
      resolver_profile.username AS resolver_username,
      resolver_profile.verified_display_name AS resolver_display_name,
      CASE WHEN f.resolved_by_id IS NULL THEN NULL ELSE resolver_profile.id IS NULL END AS resolver_is_deleted,
`
  const postCase = sql`CASE
        WHEN f.post_id IS NOT NULL AND p.deleted_at IS NULL THEN COALESCE(
          NULLIF(BTRIM(p.title), ''), slug.slug, NULLIF(BTRIM(LEFT(p.markdown, 80)), ''), 'post'
        )
        WHEN f.post_id IS NOT NULL THEN 'post'
`
  const commonCases = sql`
        WHEN f.hostname_id IS NOT NULL THEN COALESCE(h.hostname, 'url_hostname')
        WHEN f.rss_feed_item_id IS NOT NULL AND rfi.deleted_at IS NULL THEN COALESCE(
          NULLIF(BTRIM(rfi.data->>'title'), ''), NULLIF(BTRIM(rfi.data->>'url'), ''), 'rss_feed_item'
        )
        WHEN f.rss_feed_item_id IS NOT NULL THEN 'rss_feed_item'
`
  const caseEnd = sql`
        ELSE f.flag_type::text
      END AS entity_label
`
  const commonJoins = sql`
    LEFT JOIN posts p ON p.id = f.post_id
    LEFT JOIN LATERAL (
      SELECT ps.slug FROM post_slugs ps WHERE ps.post_id = p.id ORDER BY ps.id DESC LIMIT 1
    ) slug ON true
    LEFT JOIN url_hostnames h ON h.id = f.hostname_id
    LEFT JOIN rss_feed_items rfi ON rfi.id = f.rss_feed_item_id
    LEFT JOIN view_users_public resolver_profile ON resolver_profile.id = f.resolved_by_id
`
  return prefix
    .append(sql`target_profile.username AS reported_username,`)
    .append(postCase)
    .append(sql`WHEN f.reported_user_id IS NOT NULL THEN CASE
      WHEN target_profile.id IS NOT NULL THEN COALESCE(
        NULLIF(BTRIM(target_profile.verified_display_name), ''), target_profile.username, 'user'
      ) ELSE 'user' END`)
    .append(commonCases)
    .append(caseEnd)
    .append(sql`FROM report_integrity_flags f`)
    .append(commonJoins)
    .append(sql`LEFT JOIN view_users_public target_profile ON target_profile.id = f.reported_user_id
      WHERE f.id = ANY(${ids}::uuid[])`)
}
