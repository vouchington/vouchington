import sql, { type SQLStatement } from 'sql-template-strings'

export function reportTargetPathSql({
  omitUnpublishedCommunityPath = false,
  communityPostNotApproved,
}: {
  omitUnpublishedCommunityPath?: boolean
  communityPostNotApproved?: (alias: 'target_post' | 'root_post') => SQLStatement
} = {}) {
  const statement = sql`CASE
    WHEN r.reported_user_id IS NOT NULL THEN
      '/user/' || target_user_profile.username
    WHEN r.hostname_id IS NOT NULL THEN
      '/domain/' || target_hostname.hostname
    WHEN r.post_id IS NOT NULL AND target_post.post_type = 'comment' THEN `
  statement.append(
    guardedCommunityPathSql(
      'root_post',
      sql`'/' || `
        .append(postTypePathSegmentSql('root_post.post_type'))
        .append(sql` || '/' || root_post_slug.slug || '/comment/' || target_post.id::text`),
      omitUnpublishedCommunityPath ? communityPostNotApproved : undefined,
    ),
  )
  statement.append(sql`
    WHEN r.post_id IS NOT NULL THEN `)
  statement.append(
    guardedCommunityPathSql(
      'target_post',
      sql`'/' || `
        .append(postTypePathSegmentSql('target_post.post_type'))
        .append(sql` || '/' || target_post_slug.slug`),
      omitUnpublishedCommunityPath ? communityPostNotApproved : undefined,
    ),
  )
  statement.append(sql`
    ELSE NULL
  END`)
  return statement
}

export function reportAdminActionPathSql() {
  const statement = sql`CASE
    WHEN r.reported_user_id IS NOT NULL THEN
      '/user/' || target_user_profile.username || '/admin'
    WHEN r.hostname_id IS NOT NULL THEN
      '/domain/' || target_hostname.hostname
    WHEN r.post_id IS NOT NULL THEN
      `
  statement.append(reportTargetPathSql())
  statement.append(sql`
    ELSE NULL
  END`)
  return statement
}

export function reportTargetUserIdSql() {
  return sql`CASE
    WHEN r.reported_user_id IS NOT NULL THEN r.reported_user_id
    WHEN r.post_id IS NOT NULL THEN target_post.created_by_id
    ELSE NULL
  END`
}

function guardedCommunityPathSql(
  alias: 'target_post' | 'root_post',
  pathSql: ReturnType<typeof sql>,
  communityPostNotApproved?: (postAlias: 'target_post' | 'root_post') => SQLStatement,
) {
  if (!communityPostNotApproved) return pathSql
  return sql`CASE WHEN `
    .append(communityPostNotApproved(alias))
    .append(sql` THEN NULL ELSE `)
    .append(pathSql)
    .append(sql` END`)
}

function postTypePathSegmentSql(expression: string) {
  return sql`CASE `.append(expression).append(sql`
      WHEN 'story' THEN 'story'
      WHEN 'review' THEN 'review'
      WHEN 'article' THEN 'article'
      WHEN 'blog_post' THEN 'blog-post'
      WHEN 'experience' THEN 'experience'
      WHEN 'link' THEN 'link'
      ELSE 'discussion'
    END`)
}
