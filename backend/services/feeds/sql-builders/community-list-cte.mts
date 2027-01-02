import sql, { type SQLStatement } from 'sql-template-strings'
import {
  buildActiveCommunityMemberClause,
  buildNoActiveCommunityBanClause,
} from '@modules/feed-query-builders/active-community-member'

export function buildCommunityListProxyFollowedTopicsCTE(userId: string): SQLStatement {
  return sql`/* buildCommunityListProxyFollowedTopicsCTE:fragment */
    SELECT clit.topic_id
    FROM community_list_topics clit
    JOIN relation__user__proxy_follow__community r ON r.object_id = clit.community_id
    JOIN communities c ON c.id = clit.community_id AND c.deleted_at IS NULL
    WHERE r.subject_id = ${userId} AND r.deleted_at IS NULL AND clit.removed_at IS NULL
      AND ((c.visibility = 'public' AND `
    .append(buildNoActiveCommunityBanClause(sql`c.id`, sql`r.subject_id`))
    .append(sql`) OR EXISTS (
        SELECT 1 FROM community_members member
        WHERE member.community_id = c.id AND member.user_id = ${userId} AND `)
    .append(buildActiveCommunityMemberClause()).append(sql`
      ))`)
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
        SELECT 1 FROM community_members member
        WHERE member.community_id = c.id AND member.user_id = ${userId} AND `.append(
    buildActiveCommunityMemberClause(),
  ).append(sql`
      ))`)
}
