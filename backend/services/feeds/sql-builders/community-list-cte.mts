import sql, { type SQLStatement } from 'sql-template-strings'

export function buildCommunityListProxyFollowedTopicsCTE(userId: string): SQLStatement {
  return sql`/* buildCommunityListProxyFollowedTopicsCTE:fragment */
    SELECT clit.topic_id
    FROM community_list_topics clit
    JOIN relation__user__proxy_follow__community r ON r.object_id = clit.community_id
    JOIN communities c ON c.id = clit.community_id AND c.deleted_at IS NULL
    WHERE r.subject_id = ${userId} AND r.deleted_at IS NULL AND clit.removed_at IS NULL
      AND (c.visibility = 'public' OR EXISTS (
        SELECT 1 FROM community_members cm
        WHERE cm.community_id = c.id AND cm.user_id = ${userId} AND cm.removed_at IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM community_bans ban
            WHERE ban.community_id = cm.community_id AND ban.user_id = cm.user_id
              AND ban.lifted_at IS NULL
              AND COALESCE(ban.expires_at, 'infinity'::timestamptz) > CURRENT_TIMESTAMP
          )
      ))`
}

export function buildCommunityListTopicsCTE(communityId: string): SQLStatement {
  return sql`/* buildCommunityListTopicsCTE:fragment */
    SELECT clit.topic_id
    FROM community_list_topics clit
    JOIN communities c ON c.id = clit.community_id AND c.deleted_at IS NULL
    WHERE clit.community_id = ${communityId}
      AND clit.removed_at IS NULL`
}

export function buildCommunityListProxyMutedTopicsCTE(userId: string): SQLStatement {
  return sql`/* buildCommunityListProxyMutedTopicsCTE:fragment */
    SELECT clit.topic_id
    FROM community_list_topics clit
    JOIN relation__user__proxy_mute__community r ON r.object_id = clit.community_id
    JOIN communities c ON c.id = clit.community_id AND c.deleted_at IS NULL
    WHERE r.subject_id = ${userId} AND r.deleted_at IS NULL AND clit.removed_at IS NULL
      AND (c.visibility = 'public' OR EXISTS (
        SELECT 1 FROM community_members cm
        WHERE cm.community_id = c.id AND cm.user_id = ${userId} AND cm.removed_at IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM community_bans ban
            WHERE ban.community_id = cm.community_id AND ban.user_id = cm.user_id
              AND ban.lifted_at IS NULL
              AND COALESCE(ban.expires_at, 'infinity'::timestamptz) > CURRENT_TIMESTAMP
          )
      ))`
}
