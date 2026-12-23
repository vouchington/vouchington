import sql, { type SQLStatement } from 'sql-template-strings'
import { buildStablePostHotRankExpression } from '@services/posts/search/stable-hot-rank'
import {
  buildViewerPostDiscoveryEligibilityFilter,
  buildHostnameExclusionExists,
} from '@modules/feed-query-builders'
import { buildCommunityPublicationStateClause } from '@modules/feed-query-builders/post-publication-eligibility-clauses'
import {
  keyedTopicMembershipExists,
  keyedTopicAliasMembershipExists,
  keyedUniversalTopicMembershipExists,
} from '@modules/feed-query-builders/topic-membership-probes'
import type { PrivateUser } from '@services/users/types'
import type { PostFeedOptions } from '../../types.mts'
import { buildCommunityScopeFilter, type PostFeedCommunityScope } from './community-scope.mts'
import {
  POST_TOPIC_CATEGORY_RELATION_TABLE,
  POST_TOPIC_ALIAS_CATEGORY_RELATION_TABLE,
} from '@services/entity-relations/metadata'

export type PostFeedWalkSort = 'new' | 'hot' | 'best'

export type PostFeedEligibilityOptions = {
  currentUser: Pick<PrivateUser, '__entity_type' | 'id' | 'roles'>
  communityScope: PostFeedCommunityScope
  postTypes: PostFeedOptions['post_types']
  sort: PostFeedWalkSort
  textSearchQuery: PostFeedOptions['text_search_query']
  universalTopicIds: PostFeedOptions['universal_topic_ids']
  hashtagTopicIds: PostFeedOptions['hashtag_topic_ids']
  hashtagAliasIds: PostFeedOptions['hashtag_alias_ids']
  hasUnknownHashtag: PostFeedOptions['has_unknown_hashtag']
}

export function appendEligiblePostsCTE(
  query: SQLStatement,
  options: PostFeedEligibilityOptions,
): void {
  query.append(sql`, eligible_posts AS NOT MATERIALIZED (`)
  appendEligiblePostsSelect(query, options)
  query.append(sql`)`)
}

export function appendEligiblePostsSelect(
  query: SQLStatement,
  {
    currentUser,
    communityScope,
    postTypes,
    sort,
    textSearchQuery,
    universalTopicIds,
    hashtagTopicIds,
    hashtagAliasIds,
    hasUnknownHashtag,
  }: PostFeedEligibilityOptions,
  targetPostId?: SQLStatement,
): void {
  const isAdministrator = currentUser.roles.includes('administrator')
  const discoveryEligibility = buildViewerPostDiscoveryEligibilityFilter('posts', 'root_post', {
    currentUserId: currentUser.id,
    // Staff access skips community approval, so the Communities feed reads as an ordinary member.
    isAdministrator: communityScope !== 'joined' && isAdministrator,
  })
  query.append(sql`
      SELECT
        posts.id,
        posts.post_type,
        posts.community_id,
        posts.experience_series_id,
        posts.created_at,
        posts.created_by_id,
        posts.is_anonymous,
        posts.broadcast,
        posts.votes_score_net,
        posts.votes_score_sort`)
  if (sort === 'hot')
    query
      .append(sql`,\n        `)
      .append(buildStablePostHotRankExpression('posts'))
      .append(sql` AS hot_score`)
  const uniqueUniversalTopicIds = [...new Set(universalTopicIds ?? [])]
  query.append(sql`
      FROM posts`)
  query.append(sql`
      JOIN posts root_post ON root_post.id = COALESCE(posts.root_post_id, posts.id)
      WHERE 1 = 1`)
  if (targetPostId) query.append(sql` AND posts.id = `).append(targetPostId)
  query.append(sql` AND `).append(hotScoreEligibilityFilter(sort))
  // `hide` on a comment only collapses it in its thread. Feeds exclude comments unless a caller asks
  // for them, so the comment exemption is added only then and the usual anti-join stays plain.
  const hiddenPostCheck = sql`NOT EXISTS (
        SELECT 1 FROM hidden_posts WHERE hidden_posts.post_id = posts.id
      )`
  query.append(sql`
      AND `)
  query.append(
    postTypes?.includes('comment')
      ? sql`(posts.post_type = 'comment' OR `.append(hiddenPostCheck).append(sql`)`)
      : hiddenPostCheck,
  )
  query.append(sql`
      AND NOT EXISTS (
        SELECT 1 FROM excluded_users WHERE excluded_users.user_id = posts.created_by_id
      )
      AND NOT EXISTS (
        SELECT 1
        FROM `)
  query
    .append(POST_TOPIC_CATEGORY_RELATION_TABLE)
    .append(sql` AS post_topic_categories
        JOIN excluded_topics ON excluded_topics.topic_id = post_topic_categories.object_id
        WHERE post_topic_categories.subject_id = posts.id
          AND post_topic_categories.deleted_at IS NULL
          AND post_topic_categories.votes_score_net > 0
      )
      AND NOT EXISTS (
        SELECT 1
        FROM post_review_topic_ratings
        JOIN excluded_topics ON excluded_topics.topic_id = post_review_topic_ratings.topic_id
        WHERE post_review_topic_ratings.post_id = posts.id
      )
      -- Keep the alias exclusion on this delivery. A plain anti-join can hash
      -- every post's aliases before checking the first delivery.
      AND (NOT EXISTS (SELECT 1 FROM excluded_topics) OR NOT COALESCE((
        SELECT TRUE FROM `)
    .append(POST_TOPIC_ALIAS_CATEGORY_RELATION_TABLE).append(sql` post_alias
        WHERE post_alias.subject_id = posts.id
          AND post_alias.deleted_at IS NULL
          AND post_alias.votes_score_net > 0
          AND COALESCE((SELECT alias.topic_id FROM topic_aliases alias
            WHERE alias.id = post_alias.object_id) IN (SELECT topic_id FROM excluded_topics), FALSE)
        ORDER BY post_alias.created_at DESC, post_alias.object_id DESC
        LIMIT 1
      ), FALSE))
      AND `)
  query.append(buildCommunityScopeFilter(communityScope))
  query.append(sql` AND `).append(discoveryEligibility)
  // Following keeps staff access for its other posts, so only community approval is added back.
  if (communityScope === 'following' && isAdministrator)
    query.append(sql` AND `).append(buildCommunityPublicationStateClause('root_post', true))
  query
    .append(sql`
      AND NOT EXISTS (
        SELECT 1
        FROM relation__post__related__url pru
        JOIN urls ON urls.id = pru.object_id
        JOIN url_hostnames blocked_hostname ON blocked_hostname.id = urls.hostname_id
        WHERE pru.subject_id = posts.id
          AND pru.deleted_at IS NULL
          AND pru.votes_score_net > 0
          AND (`)
    .append(
      buildHostnameExclusionExists(
        currentUser.id,
        sql`blocked_hostname.id`,
        sql`blocked_hostname.reversed_hostname`,
      ),
    ).append(sql` OR blocked_hostname.is_blocked)
      )
  `)
  if (postTypes?.length) {
    query.append(sql`
      AND posts.post_type = ANY(${postTypes})
      AND posts.post_type != 'topic_recommendation'
    `)
  } else {
    query.append(sql`
      AND posts.post_type NOT IN ('article', 'comment', 'topic_recommendation')
    `)
  }
  if (textSearchQuery?.trim()) {
    query.append(sql`
      AND posts.search_vector @@ websearch_to_tsquery('voucha_english', ${textSearchQuery.trim()})
    `)
  }
  if (hasUnknownHashtag) query.append(sql`\n      AND FALSE`)
  for (const topicId of [...new Set(hashtagTopicIds ?? [])]) {
    query.append(sql`\n      AND `).append(keyedTopicMembershipExists('posts.id', topicId))
  }
  for (const aliasId of [...new Set(hashtagAliasIds ?? [])]) {
    query.append(sql`\n      AND `).append(keyedTopicAliasMembershipExists('posts.id', aliasId))
  }
  for (const topicId of uniqueUniversalTopicIds) {
    query
      .append(sql`
      AND `)
      .append(keyedUniversalTopicMembershipExists('posts.id', topicId))
  }
}

function hotScoreEligibilityFilter(sort: PostFeedWalkSort): SQLStatement {
  // Ranked walks read only positively voted posts. `best` also names the partial index it walks.
  return sort === 'new' ? sql`TRUE` : sql`posts.votes_score_net > 0 AND posts.deleted_at IS NULL`
}
