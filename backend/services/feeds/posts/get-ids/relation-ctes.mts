import sql, { type SQLStatement } from 'sql-template-strings'
import type { PostFeedOptions } from '../../types.mts'
import {
  buildCommunityListProxyFollowedTopicsCTE,
  buildCommunityListProxyMutedTopicsCTE,
  buildCommunityListTopicsCTE,
  buildExcludedCTE,
  buildFollowedCTE,
  buildHiddenCTE,
} from '../../sql-builders/index.mts'

export function appendPostFeedRelationCTEs(
  query: SQLStatement,
  {
    communityId,
    currentUserId,
    feedType,
  }: { communityId?: string; currentUserId: string; feedType: PostFeedOptions['feed_type'] },
): SQLStatement {
  if (feedType === 'follow_communities' || (feedType === 'any' && !communityId))
    query.append(buildJoinedCommunitiesCTE(currentUserId)).append(sql`,
    `)
  return query
    .append(
      buildFollowedCTE(currentUserId, {
        relationTable: 'relation__user__follow__user',
        idColumn: 'user_id',
        cteAlias: 'followed_users',
      }),
    )
    .append(sql`,
    `)
    .append(buildFollowedTopicsCTE({ communityId, currentUserId }))
    .append(sql`,
    `)
    .append(buildExcludedTopicsCTE(currentUserId))
    .append(sql`,
    `)
    .append(buildExcludedUsersCTE(currentUserId))
    .append(sql`,
    `)
    .append(
      buildHiddenCTE(currentUserId, {
        relationTable: 'relation__user__hide__post',
        idColumn: 'post_id',
        cteAlias: 'hidden_posts',
      }),
    )
}

/** A ban normally removes the membership; this also excludes an active ban whose row is still live. */
function buildJoinedCommunitiesCTE(currentUserId: string): SQLStatement {
  return sql`/* buildJoinedCommunitiesCTE:fragment */
    joined_communities AS (
      SELECT member.community_id
      FROM community_members member
      WHERE member.user_id = ${currentUserId}
        AND member.removed_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM community_bans ban
          WHERE ban.community_id = member.community_id AND ban.user_id = member.user_id
            AND ban.lifted_at IS NULL
            AND COALESCE(ban.expires_at, 'infinity'::timestamptz) > CURRENT_TIMESTAMP
        )
    )`
}

function buildFollowedTopicsCTE({
  communityId,
  currentUserId,
}: {
  communityId?: string
  currentUserId: string
}): SQLStatement {
  return sql`/* buildFollowedCTE:fragment */
    followed_topics AS (
      `.append(
    communityId
      ? buildCommunityListTopicsCTE(communityId)
      : sql`SELECT object_id AS topic_id
      FROM relation__user__follow__topic
      WHERE subject_id = ${currentUserId}
        AND deleted_at IS NULL
      UNION
      `.append(buildCommunityListProxyFollowedTopicsCTE(currentUserId)),
  ).append(sql`
    )`)
}

function buildExcludedTopicsCTE(currentUserId: string): SQLStatement {
  return sql`/* buildExcludedCTE:fragment */
    excluded_topics AS (
      SELECT object_id AS topic_id
      FROM relation__user__mute__topic
      WHERE subject_id = ${currentUserId}
        AND deleted_at IS NULL
      UNION
      `.append(buildCommunityListProxyMutedTopicsCTE(currentUserId)).append(sql`
    )`)
}

function buildExcludedUsersCTE(currentUserId: string): SQLStatement {
  return buildExcludedCTE(
    currentUserId,
    {
      relationTable: 'relation__user__mute__user',
      idColumn: 'user_id',
      cteAlias: 'excluded_users',
    },
    ['relation__user__block__user'],
  )
}
