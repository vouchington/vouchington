import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type {
  SearchRecentAutomodActionsOptions,
  SearchRecentAutomodActionsResult,
} from './types.mts'
import { buildRecentAutomodActionsQuery } from './recent-actions-query.mts'
import { buildRecentAutomodActionsStatsQuery } from './recent-actions-stats-query.mts'
import {
  decodeRecentAutomodActionsCursor,
  encodeRecentAutomodActionsCursor,
  normalizeRecentAction,
  type RawRecentAutomodAction,
} from './recent-actions-utils.mts'
export { parseAutomodActionSourceKey } from './recent-actions-utils.mts'

export async function searchRecentAutomodActions(
  communityId: string,
  options: SearchRecentAutomodActionsOptions = {},
): Promise<SearchRecentAutomodActionsResult> {
  const limit = Math.min(Math.max(Math.floor(options.limit ?? 25), 1), 100)
  const baseQuery = buildRecentAutomodActionsQuery(communityId, options)
  const statsQuery = buildRecentAutomodActionsStatsQuery(communityId, options)
  const cursor = options.after ? decodeRecentAutomodActionsCursor(options.after) : null
  const query = sql`/* searchRecentAutomodActions:paged */
    WITH filtered_actions AS (
      `.append(baseQuery).append(sql`
    )
    SELECT
      paged.source_key, paged.source_type, paged.post_id, paged.community_id,
      paged.agent_moderation_id, paged.input_sha256, paged.moderator_slug, paged.title,
      paged.authored_title, paged.declared_language, paged.lingua_rs_detected_language,
      paged.markdown_preview, paged.post_type, paged.root_post_id, paged.created_at,
      paged.action_at, paged.confidence_score, paged.is_flagged, paged.categories,
      paged.model_output, paged.current_state, paged.feedback_label,
      CASE
        WHEN paged.post_type = 'comment' AND root_post.id IS NOT NULL THEN
          '/' || CASE root_post.post_type
            WHEN 'data_point' THEN 'data-point'
            WHEN 'blog_post' THEN 'blog-post'
            WHEN 'topic_recommendation' THEN 'topic-recommendations'
            ELSE root_post.post_type::text
          END || '/' || root_post.id::text || '/comment/' || paged.post_id::text
        WHEN paged.post_type = 'topic_recommendation' THEN
          '/topic-recommendations/' || paged.post_id::text || '/edit'
        ELSE
          '/' || CASE paged.post_type
            WHEN 'data_point' THEN 'data-point'
            WHEN 'blog_post' THEN 'blog-post'
            ELSE paged.post_type::text
          END || '/' || paged.post_id::text
      END AS post_href
    FROM (
      SELECT *
      FROM filtered_actions
      WHERE feedback_label IS NULL
  `)

  if (cursor) {
    if (cursor.confidenceScore === null) {
      query.append(sql`
        AND confidence_score IS NULL
        AND (
          action_at < ${cursor.actionAt}::timestamptz
          OR (action_at = ${cursor.actionAt}::timestamptz AND source_key < ${cursor.sourceKey})
        )
      `)
    } else {
      query.append(sql`
        AND (
          confidence_score > ${cursor.confidenceScore}
          OR confidence_score IS NULL
          OR (
            confidence_score = ${cursor.confidenceScore}
            AND (
              action_at < ${cursor.actionAt}::timestamptz
              OR (action_at = ${cursor.actionAt}::timestamptz AND source_key < ${cursor.sourceKey})
            )
          )
        )
      `)
    }
  }
  query.append(sql`
      ORDER BY confidence_score ASC NULLS LAST, action_at DESC, source_key DESC
      LIMIT ${limit + 1}
    ) paged
    LEFT JOIN posts root_post
      ON root_post.id = paged.root_post_id
     AND paged.post_type = 'comment'
    ORDER BY paged.confidence_score ASC NULLS LAST, paged.action_at DESC, paged.source_key DESC
  `)

  const [{ rows }, { rows: statsRows }] = await Promise.all([read(query), read(statsQuery)])
  const rawActions = rows as RawRecentAutomodAction[]
  const stats = statsRows[0] as RawRecentAutomodAction | undefined
  const hasNextPage = rawActions.length > limit
  const pageRows = hasNextPage ? rawActions.slice(0, limit) : rawActions

  return {
    actions: pageRows.map(normalizeRecentAction),
    hasNextPage,
    endCursor:
      hasNextPage && pageRows.length > 0
        ? encodeRecentAutomodActionsCursor(pageRows.at(-1)!)
        : null,
    stats: buildStats(stats),
  }
}

function buildStats(row: RawRecentAutomodAction | undefined) {
  const totalCount = Number(row?.total_count ?? 0)
  const falsePositiveCount = Number(row?.false_positive_count ?? 0)
  return {
    total_count: totalCount,
    false_positive_count: falsePositiveCount,
    false_positive_rate: totalCount > 0 ? falsePositiveCount / totalCount : 0,
  }
}
