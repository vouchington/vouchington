import type { PrivateUser } from '@services/users/types'
import sql from 'sql-template-strings'
import type { QueryOptions } from '@data-stores/psql/types'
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
  options: QueryOptions = {},
): Promise<Record<string, string[]>> {
  if (urlIds.length === 0) return {}

  const eligibilityFilter = currentUser
    ? buildViewerPostDiscoveryEligibilityFilter('posts', 'root_post', {
        currentUserId: currentUser.id,
        isAdministrator: currentUser.roles.includes('administrator'),
      })
    : buildPublicPostEligibilityFilter('posts', 'root_post')
  const maxPostsPerUrl = getPostsWorkLimit('max_posts_per_url')

  // The ID semijoin lets both plan modes probe urls_pkey when the batch array comparison
  // would choose a sequential scan. Keep the canonical filter outside the materialized lookup.
  // canonical_urls pairs each requested URL with itself and its canonical URL. Each pair reads
  // both post sources newest first and stops at the limit, with eligibility inside the read so
  // hidden posts do not use it up. The newest posts of the union are among those of each source.
  const query = sql`/* getPostIdsByUrlIds */
    WITH requested_urls AS MATERIALIZED (
      SELECT id AS origin_url_id, canonical_url_id
      FROM urls
      WHERE EXISTS (SELECT 1 FROM unnest(${urlIds}::uuid[]) AS input(id) WHERE input.id = urls.id)
    ),
    canonical_urls AS (
      SELECT DISTINCT input.id AS origin_url_id, input.id
      FROM unnest(${urlIds}::uuid[]) AS input(id)
      UNION ALL
      SELECT origin_url_id, canonical_url_id AS id
      FROM requested_urls
      WHERE canonical_url_id IS NOT NULL
    ),
    ranked_posts AS (
      SELECT
        origin_url_id,
        post_id,
        ROW_NUMBER() OVER (PARTITION BY origin_url_id ORDER BY post_id DESC) AS rn
      FROM (
        SELECT DISTINCT cu.origin_url_id, candidate.post_id
        FROM canonical_urls cu
        CROSS JOIN LATERAL (
          (
            SELECT posts.id AS post_id
            FROM "relation__post__related__url" rel
            INNER JOIN posts ON posts.id = rel.subject_id
            INNER JOIN posts root_post ON root_post.id = COALESCE(posts.root_post_id, posts.id)
            WHERE rel.object_id = cu.id
              AND rel.deleted_at IS NULL
              AND rel.votes_score_net > 0
              AND posts.deleted_at IS NULL
              AND posts.post_type != 'topic_recommendation'
  `

  query.append(sql` AND `).append(eligibilityFilter)

  query
    .append(sql`
            ORDER BY rel.subject_id DESC
            LIMIT ${maxPostsPerUrl}
          )
          UNION ALL
          (
            SELECT posts.id AS post_id
            FROM posts
            INNER JOIN posts root_post ON root_post.id = COALESCE(posts.root_post_id, posts.id)
            WHERE posts.url_id = cu.id
              AND posts.post_type = 'link'
              AND `)
    .append(eligibilityFilter).append(sql`
            ORDER BY posts.id DESC
            LIMIT ${maxPostsPerUrl}
          )
        ) candidate
      ) combined
    )
    SELECT origin_url_id, post_id
    FROM ranked_posts
    WHERE rn <= ${maxPostsPerUrl}
  `)

  const { rows } = await read(query, options)

  const result: Record<string, string[]> = {}
  for (const row of rows) {
    const urlId = row.origin_url_id as string
    const postId = row.post_id as string
    if (!result[urlId]) result[urlId] = []
    result[urlId].push(postId)
  }
  return result
}
