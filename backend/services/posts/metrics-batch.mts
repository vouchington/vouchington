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
 *
 * The reply windows read newest first. On a full window `updated_at` covers only the post and that
 * window, so editing an older reply does not move it. The only web reader is the discussion-tab
 * delta, which is off when capped, and native apps only decode the field.
 *
 * A comment always has its thread's root as `root_post_id` (`resolveCommentScope`; no constraint
 * enforces it), so a root post whose descendant window is not full already holds all of its direct
 * replies, and the separate reply read runs only for comments and full windows.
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
      SELECT p.id, p.root_post_id, p.updated_at, id_input.input_order
      FROM posts p
      JOIN id_input ON p.id = id_input.input_value
    ),
    slug_lookups AS (
      SELECT p.id, p.root_post_id, p.updated_at, slug_input.input_order
      FROM posts p
      JOIN post_slugs ps ON ps.post_id = p.id
      JOIN slug_input ON ps.slug = slug_input.input_value
    ),
    combined_posts AS (
      SELECT id, root_post_id, updated_at, input_order FROM id_lookups
      UNION
      SELECT id, root_post_id, updated_at, input_order FROM slug_lookups
    ),
    requested_posts AS (
      SELECT DISTINCT id, root_post_id FROM combined_posts
    ),
    post_counts AS (
      SELECT
        requested.id,
        descendant_metrics.count AS count__descendants,
        descendant_metrics.truncated AS descendants_truncated,
        CASE WHEN replies.in_window THEN descendant_metrics.replies ELSE child_metrics.count END
          AS count__children,
        NOT replies.in_window AND child_metrics.truncated AS children_truncated,
        follow_counts.count AS bookmarks__follow,
        save_counts.count AS bookmarks__save,
        GREATEST(descendant_metrics.updated_at, child_metrics.updated_at) AS comments_updated_at
      FROM requested_posts requested
      CROSS JOIN LATERAL (
        SELECT
          COUNT(*) FILTER (WHERE bounded.eligible) AS count,
          COUNT(*) FILTER (WHERE bounded.eligible AND bounded.direct_reply) AS replies,
          MAX(bounded.updated_at) FILTER (WHERE bounded.eligible) AS updated_at,
          COUNT(*) = ${probeLimit}::int AS truncated
        FROM (
          SELECT
            candidate_post.updated_at,
            candidate_post.parent_post_id = requested.id
              AND candidate_post.post_type = 'comment' AS direct_reply, `
  query.append(buildPublicPostEligibilityFilter('candidate_post', 'root_post'))
  query.append(sql` AS eligible
          FROM posts candidate_post
          JOIN posts root_post ON root_post.id = requested.id
          WHERE candidate_post.root_post_id = requested.id
            AND candidate_post.id > requested.id
          ORDER BY candidate_post.id DESC
          LIMIT ${probeLimit}
        ) bounded
      ) descendant_metrics
      CROSS JOIN LATERAL (
        SELECT requested.root_post_id IS NULL AND NOT descendant_metrics.truncated AS in_window
      ) replies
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
          JOIN posts root_post ON root_post.id = COALESCE(requested.root_post_id, requested.id)
          WHERE NOT replies.in_window
            AND candidate_post.parent_post_id = requested.id
            AND candidate_post.id > requested.id
          ORDER BY candidate_post.id DESC
          LIMIT ${probeLimit}
        ) bounded
      ) child_metrics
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
