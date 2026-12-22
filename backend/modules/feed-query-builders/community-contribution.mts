import sql, { type SQLStatement } from 'sql-template-strings'

export function noActiveCommunityViewerBanSql(viewerId: string): SQLStatement {
  // A scalar probe with the active-expiry index order keeps generic plans from
  // choosing a per-community history scan when ban rows are skewed toward one user.
  return sql`(SELECT TRUE FROM community_bans ban
    WHERE ban.community_id = c.id AND ban.user_id = ${viewerId}
      AND ban.lifted_at IS NULL
      AND COALESCE(ban.expires_at, 'infinity'::timestamptz) > CURRENT_TIMESTAMP
    ORDER BY COALESCE(ban.expires_at, 'infinity'::timestamptz), ban.id
    LIMIT 1) IS NOT TRUE`
}

/** The caller joins the candidate's root as access_post. */
export function postCommunityContributionSql(userId: string): SQLStatement {
  return sql`(access_post.community_id IS NULL OR EXISTS (
      SELECT 1 FROM communities c
      WHERE c.id = access_post.community_id AND c.deleted_at IS NULL
        AND (c.visibility = 'public' OR EXISTS (
          SELECT 1 FROM community_members cm
          WHERE cm.community_id = c.id AND cm.user_id = ${userId}
            AND cm.removed_at IS NULL AND `.append(noActiveCommunityViewerBanSql(userId))
    .append(sql`
        ))
    ))`)
}
