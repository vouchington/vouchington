import { read } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import { buildPublicPostEligibilityFilter } from '@modules/feed-query-builders'
import { getProfileCountCap, profileCountProbeLimit } from '@services/users/profile-count-cap'
import {
  normalizePostInputs,
  toPostMetrics,
  type NormalizedPostInput,
  type PostMetricsRow,
} from './metrics-batch-rows.mts'
import type { PostMetrics } from './types.mts'
import sql from 'sql-template-strings'

export const getPostMetricsByAnyBatch = async (
  idsOrSlugs: string[],
  options: QueryOptions = {},
): Promise<Array<PostMetrics | null>> => {
  if (idsOrSlugs.length === 0) {
    return []
  }

  const inputs = normalizePostInputs(idsOrSlugs)
  const cap = getProfileCountCap()
  const query = buildPostMetricsBatchQuery(
    inputs.filter(input => input.isId),
    inputs.filter(input => !input.isId),
    profileCountProbeLimit(cap),
  )
  const { rows } = await read<PostMetricsRow>(query.text, query.values, options)

  const results: Array<PostMetrics | null> = new Array(idsOrSlugs.length).fill(null)
  for (const row of rows) results[row.input_order] = toPostMetrics(row, cap)
  return results
}

/**
 * Each count reads at most `probeLimit` (the cap plus one) index rows for one requested post.
 * Eligibility is a column, not a WHERE filter, so ineligible comments cannot extend the read. A
 * full window therefore means "at least this many": the count is flagged capped even when some of
 * the rows it read were ineligible.
 */
function buildPostMetricsBatchQuery(
  idInputs: NormalizedPostInput[],
  slugInputs: NormalizedPostInput[],
  probeLimit: number,
) {
  const query = sql`/* getPostMetricsByAnyBatch */
    WITH id_input AS (
      SELECT unnest(${idInputs.map(i => i.value)}::uuid[]) AS input_value,
             unnest(${idInputs.map(i => i.index)}::int[]) AS input_order
    ),
    slug_input AS (
      SELECT unnest(${slugInputs.map(i => i.value)}::text[]) AS input_value,
             unnest(${slugInputs.map(i => i.index)}::int[]) AS input_order
    ),
    id_lookups AS (
      SELECT p.id, p.updated_at, id_input.input_order
      FROM posts p
      JOIN id_input ON p.id = id_input.input_value
    ),
    slug_lookups AS (
      SELECT p.id, p.updated_at, slug_input.input_order
      FROM posts p
      JOIN post_slugs ps ON ps.post_id = p.id
      JOIN slug_input ON ps.slug = slug_input.input_value
    ),
    combined_posts AS (
      SELECT id, updated_at, input_order FROM id_lookups
      UNION
      SELECT id, updated_at, input_order FROM slug_lookups
    ),
    requested_posts AS (
      SELECT DISTINCT id FROM combined_posts
    ),
    post_counts AS (
      SELECT
        requested.id,
        descendant_metrics.count AS count__descendants,
        descendant_metrics.truncated AS descendants_truncated,
        child_metrics.count AS count__children,
        child_metrics.truncated AS children_truncated,
        follow_counts.count AS bookmarks__follow,
        save_counts.count AS bookmarks__save,
        GREATEST(
          descendant_metrics.updated_at,
          child_metrics.updated_at,
          older_descendants.updated_at,
          older_children.updated_at
        ) AS comments_updated_at
      FROM requested_posts requested
      CROSS JOIN LATERAL (
        SELECT
          COUNT(*) FILTER (WHERE bounded.eligible) AS count,
          MAX(bounded.updated_at) FILTER (WHERE bounded.eligible) AS updated_at,
          COUNT(*) = ${probeLimit}::int AS truncated
        FROM (
          SELECT candidate_post.updated_at, `
  query.append(buildPublicPostEligibilityFilter('candidate_post', 'root_post'))
  query.append(sql` AS eligible
          FROM posts candidate_post
          JOIN posts root_post ON root_post.id = candidate_post.root_post_id
          WHERE candidate_post.root_post_id = requested.id
            AND candidate_post.id > requested.id
          ORDER BY candidate_post.id
          LIMIT ${probeLimit}
        ) bounded
      ) descendant_metrics
      CROSS JOIN LATERAL (
        SELECT
          COUNT(*) FILTER (WHERE bounded.eligible) AS count,
          MAX(bounded.updated_at) FILTER (WHERE bounded.eligible) AS updated_at,
          COUNT(*) = ${probeLimit}::int AS truncated
        FROM (
          SELECT
            candidate_post.updated_at,
            candidate_post.post_type = 'comment' AND `)
  query.append(buildPublicPostEligibilityFilter('candidate_post', 'root_post'))
  query.append(sql` AS eligible
          FROM posts candidate_post
          JOIN posts root_post ON root_post.id = COALESCE(candidate_post.root_post_id, candidate_post.id)
          WHERE candidate_post.parent_post_id = requested.id
            AND candidate_post.id > requested.id
          ORDER BY candidate_post.id
          LIMIT ${probeLimit}
        ) bounded
      ) child_metrics
      -- Freshness stays exact: it reads past the window only for a thread that filled it.
      CROSS JOIN LATERAL (
        SELECT MAX(candidate_post.updated_at) AS updated_at
        FROM posts candidate_post
        JOIN posts root_post ON root_post.id = candidate_post.root_post_id
        WHERE descendant_metrics.truncated
          AND candidate_post.root_post_id = requested.id
          AND candidate_post.id > requested.id
          AND `)
  query.append(buildPublicPostEligibilityFilter('candidate_post', 'root_post'))
  query.append(sql`
      ) older_descendants
      CROSS JOIN LATERAL (
        SELECT MAX(candidate_post.updated_at) AS updated_at
        FROM posts candidate_post
        JOIN posts root_post ON root_post.id = COALESCE(candidate_post.root_post_id, candidate_post.id)
        WHERE child_metrics.truncated
          AND candidate_post.parent_post_id = requested.id
          AND candidate_post.post_type = 'comment'
          AND candidate_post.id > requested.id
          AND `)
  query.append(buildPublicPostEligibilityFilter('candidate_post', 'root_post'))
  query.append(sql`
      ) older_children
      CROSS JOIN LATERAL (
        SELECT COUNT(*) AS count
        FROM (
          SELECT 1
          FROM relation__user__follow__post relation
          WHERE relation.object_id = requested.id
            AND relation.deleted_at IS NULL
          LIMIT ${probeLimit}
        ) bounded
      ) follow_counts
      CROSS JOIN LATERAL (
        SELECT COUNT(*) AS count
        FROM (
          SELECT 1
          FROM relation__user__save__post relation
          WHERE relation.object_id = requested.id
            AND relation.deleted_at IS NULL
          LIMIT ${probeLimit}
        ) bounded
      ) save_counts
    )
    SELECT
      cp.id,
      cp.input_order,
      post_counts.count__descendants,
      post_counts.descendants_truncated,
      post_counts.count__children,
      post_counts.children_truncated,
      post_counts.bookmarks__follow,
      post_counts.bookmarks__save,
      GREATEST(cp.updated_at, post_counts.comments_updated_at) AS updated_at
    FROM combined_posts cp
    JOIN post_counts ON post_counts.id = cp.id
    ORDER BY cp.input_order
  `)
  return query
}
