import type { PrivateUser } from '@services/users/types'
import sql from 'sql-template-strings'
import { read } from '@data-stores/psql'
import { getPostsWorkLimit } from '../work-limits.mts'
import {
  buildPublicPostEligibilityFilter,
  buildViewerPostDiscoveryEligibilityFilter,
} from '@modules/feed-query-builders'

/**
 * Given an array of url_id UUIDs (from RSS feed items), find posts
 * that have a `post -> related -> url` entity relation OR are link posts
 * with `posts.url_id` matching an input URL or its terminal canonical URL.
 *
 * Returns a map from url_id to an array of post IDs.
 */
export async function getPostIdsByUrlIds(
  currentUser: PrivateUser | null,
  urlIds: string[],
): Promise<Record<string, string[]>> {
  if (urlIds.length === 0) return {}

  const eligibilityFilter = currentUser
    ? buildViewerPostDiscoveryEligibilityFilter('posts', 'root_post', {
        currentUserId: currentUser.id,
        isAdministrator: currentUser.roles.includes('administrator'),
      })
    : buildPublicPostEligibilityFilter('posts', 'root_post')
  const linkPostEligibility = sql`posts.post_type = 'link' AND `.append(eligibilityFilter)

  // Fence the request-bounded PK lookup without canonical_url_id IS NOT NULL on urls: dropping
  // MATERIALIZED or moving IS NOT NULL into requested_urls lets Postgres 18 walk the full
  // idx_urls__canonical_url_id__id partial index instead of seeking urls_pkey. The
  // posts.url_id = ANY(ARRAY(...)) filter in link_posts branch 2 is logically redundant with
  // the join and kept only so Postgres seeks posts.url_id instead of Merge Joining posts.
  const query = sql`/* getPostIdsByUrlIds */
    WITH requested_urls AS MATERIALIZED (
      SELECT id AS origin_url_id, canonical_url_id
      FROM urls
      WHERE id = ANY(${urlIds}::uuid[])
    ),
    canonical_urls AS (
      SELECT DISTINCT input.id AS origin_url_id, input.id
      FROM unnest(${urlIds}::uuid[]) AS input(id)
      UNION ALL
      SELECT origin_url_id, canonical_url_id AS id
      FROM requested_urls
      WHERE canonical_url_id IS NOT NULL
    ),
    relation_posts AS (
      SELECT
        cu.origin_url_id,
        posts.id AS post_id
      FROM "relation__post__related__url" rel
      INNER JOIN canonical_urls cu ON cu.id = rel.object_id
      INNER JOIN posts ON posts.id = rel.subject_id
      INNER JOIN posts root_post ON root_post.id = COALESCE(posts.root_post_id, posts.id)
      WHERE rel.deleted_at IS NULL
        AND rel.votes_score_net > 0
        AND posts.deleted_at IS NULL
        AND posts.post_type != 'topic_recommendation'
  `

  query.append(sql` AND `).append(eligibilityFilter)

  query
    .append(sql`
    ),
    link_posts AS (
      SELECT
        posts.url_id AS origin_url_id,
        posts.id AS post_id
      FROM posts
      INNER JOIN posts root_post ON root_post.id = COALESCE(posts.root_post_id, posts.id)
      WHERE posts.url_id = ANY(${urlIds}::uuid[])
        AND `)
    .append(linkPostEligibility)
    .append(sql`
      UNION ALL
      SELECT
        origin.origin_url_id,
        posts.id AS post_id
      FROM posts
      INNER JOIN requested_urls origin
        ON origin.canonical_url_id = posts.url_id
          AND origin.canonical_url_id IS NOT NULL
      INNER JOIN posts root_post ON root_post.id = COALESCE(posts.root_post_id, posts.id)
      WHERE posts.url_id = ANY(ARRAY(
        SELECT canonical_url_id
        FROM requested_urls
        WHERE canonical_url_id IS NOT NULL
      ))
        AND `)
    .append(linkPostEligibility)

  query.append(sql`
    ),
    ranked_posts AS (
      SELECT
        origin_url_id,
        post_id,
        ROW_NUMBER() OVER (PARTITION BY origin_url_id ORDER BY post_id DESC) AS rn
      FROM (
        SELECT * FROM relation_posts
        UNION
        SELECT * FROM link_posts
      ) combined
    )
    SELECT origin_url_id, post_id
    FROM ranked_posts
    WHERE rn <= ${getPostsWorkLimit('max_posts_per_url')}
  `)

  const { rows } = await read(query)

  const result: Record<string, string[]> = {}
  for (const row of rows) {
    const urlId = row.origin_url_id as string
    const postId = row.post_id as string
    if (!result[urlId]) result[urlId] = []
    result[urlId].push(postId)
  }
  return result
}
