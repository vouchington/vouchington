import { read } from '@data-stores/psql'
import {
  buildDirectPostEligibilityFilter,
  type DirectPostEligibilityOptions,
} from '@modules/feed-query-builders'
import sql, { type SQLStatement } from 'sql-template-strings'
import { getCommentLookDownLimits } from './placeholder-config.mts'
import { buildCommentIsValidSql, buildLookDownKeepLateral } from './placeholder-sql.mts'

export type DescendantRow = {
  head_ordinal: number
  id: string
  parent_post_id: string
  depth: number
  is_valid: boolean
  is_sentinel: boolean
  boundary_keep: boolean
}

function appendIsHiddenSql(
  statement: SQLStatement,
  alias: string,
  currentUserId: string | null,
): void {
  if (!currentUserId) {
    statement.append(sql`false`)
    return
  }
  statement.append(sql`EXISTS (SELECT 1 FROM relation__user__hide__post hidden
      WHERE hidden.subject_id = ${currentUserId} AND hidden.object_id = `)
  statement.append(alias)
  statement.append(sql`.id AND hidden.deleted_at IS NULL)`)
}

export async function readCommentDescendantRows(input: {
  rootId: string
  startId: string
  headLimit: number
  afterId?: string
  currentUserId: string | null
  eligibility: DirectPostEligibilityOptions
  maxDepth: number
  maxChildrenPerHead: number
  maxRows: number
}): Promise<DescendantRow[]> {
  const { rootId, startId, headLimit, afterId, currentUserId, eligibility } = input
  const { maxDepth, maxChildrenPerHead, maxRows } = input
  const perParentLimit = Math.min(maxChildrenPerHead, maxRows)
  const lookDownLimits = getCommentLookDownLimits()
  const statement = sql`/* getVisibleCommentDescendantIdsPage */
    WITH head_candidates AS MATERIALIZED (
      SELECT p.id, p.parent_post_id, p.deleted_at, p.approved_at, p.created_by_id
      FROM posts p
      JOIN posts access_post ON access_post.id = ${rootId}
      WHERE p.root_post_id IS NOT DISTINCT FROM ${rootId}
        AND p.parent_post_id = ${startId}
        AND p.post_type = 'comment'`
  if (afterId) statement.append(sql` AND p.id > ${afterId}`)
  statement.append(sql` AND `)
  statement.append(buildDirectPostEligibilityFilter('access_post', 'access_post', eligibility))
  statement.append(sql`
      ORDER BY p.id LIMIT ${headLimit + 1}
    ),
    heads AS MATERIALIZED (
      SELECT row_number() OVER (ORDER BY hc.id)::integer AS head_ordinal,
        hc.id, hc.parent_post_id, 1 AS depth, `)
  appendIsHiddenSql(statement, 'hc', currentUserId)
  statement.append(sql` AS is_hidden, `)
  statement.append(buildCommentIsValidSql('hc', eligibility))
  statement.append(sql` AS is_valid FROM head_candidates hc ORDER BY hc.id
    ),
    expandable_heads AS MATERIALIZED (
      SELECT e.head_ordinal, LEAST(${perParentLimit}::integer,
        (${maxRows}::integer / e.expandable_count)
          + CASE WHEN e.expandable_ordinal <= (${maxRows}::integer % e.expandable_count) THEN 1 ELSE 0 END
      )::integer AS child_limit
      FROM (
        SELECT h.head_ordinal,
          row_number() OVER (ORDER BY h.head_ordinal)::integer AS expandable_ordinal,
          count(*) OVER ()::integer AS expandable_count
        FROM heads h
        WHERE h.head_ordinal <= ${headLimit} AND NOT h.is_hidden AND ${maxDepth} >= 2
      ) e
    ),
    depth2 AS MATERIALIZED (
      SELECT h.head_ordinal, c.id, c.parent_post_id, 2 AS depth,
        c.is_hidden, c.is_valid, eh.child_limit
      FROM heads h
      JOIN expandable_heads eh ON eh.head_ordinal = h.head_ordinal
      CROSS JOIN LATERAL (
        SELECT p.id, p.parent_post_id, `)
  appendIsHiddenSql(statement, 'p', currentUserId)
  statement.append(sql` AS is_hidden, `)
  statement.append(buildCommentIsValidSql('p', eligibility))
  statement.append(sql` AS is_valid
        FROM posts p
        WHERE p.root_post_id IS NOT DISTINCT FROM ${rootId}
          AND p.parent_post_id = h.id AND p.id > h.id AND p.post_type = 'comment'
        ORDER BY p.id LIMIT eh.child_limit
      ) c
      WHERE eh.child_limit > 0
      LIMIT ${maxRows}
    ),
    deeper_heads AS MATERIALIZED (
      SELECT d2.head_ordinal, (${maxChildrenPerHead}::integer - count(*)::integer) AS head_remaining
      FROM depth2 d2
      WHERE ${maxDepth} >= 3 AND (SELECT count(*) FROM depth2) < ${maxRows}
      GROUP BY d2.head_ordinal
      HAVING count(*) < ${maxChildrenPerHead}
      ORDER BY d2.head_ordinal
    ),
    deeper_children AS MATERIALIZED (
      SELECT dh.head_ordinal, sub.id, sub.parent_post_id, sub.depth,
        sub.is_hidden, sub.is_valid, sub.child_limit
      FROM deeper_heads dh
      CROSS JOIN LATERAL (
        WITH RECURSIVE sub_walk AS (
          SELECT d2.id, d2.parent_post_id, 2 AS depth, d2.is_hidden, d2.is_valid,
            LEAST(d2.child_limit, dh.head_remaining) AS child_limit, true AS is_seed
          FROM depth2 d2
          WHERE d2.head_ordinal = dh.head_ordinal AND NOT d2.is_hidden
          UNION ALL
          SELECT c.id, c.parent_post_id, sw.depth + 1, c.is_hidden, c.is_valid,
            sw.child_limit, false AS is_seed
          FROM sub_walk sw
          CROSS JOIN LATERAL (
            SELECT p.id, p.parent_post_id, `)
  appendIsHiddenSql(statement, 'p', currentUserId)
  statement.append(sql` AS is_hidden, `)
  statement.append(buildCommentIsValidSql('p', eligibility))
  statement.append(sql` AS is_valid
            FROM posts p
            WHERE p.root_post_id IS NOT DISTINCT FROM ${rootId}
              AND p.parent_post_id = sw.id AND p.id > sw.id AND p.post_type = 'comment'
            ORDER BY p.id LIMIT sw.child_limit
          ) c
          WHERE NOT sw.is_hidden AND sw.depth < ${maxDepth}
        )
        SELECT sw.id, sw.parent_post_id, sw.depth, sw.is_hidden, sw.is_valid, sw.child_limit
        FROM sub_walk sw WHERE NOT sw.is_seed LIMIT dh.head_remaining
      ) sub
      LIMIT GREATEST(0, ${maxRows} - (SELECT count(*) FROM depth2))
    ),
    kept_children AS MATERIALIZED (
      SELECT d2.head_ordinal, d2.id, d2.parent_post_id, d2.depth, d2.is_hidden, d2.is_valid,
        COALESCE(LEAST(d2.child_limit, dh.head_remaining), d2.child_limit) AS child_limit
      FROM depth2 d2
      LEFT JOIN deeper_heads dh ON dh.head_ordinal = d2.head_ordinal
      UNION ALL
      SELECT dc.head_ordinal, dc.id, dc.parent_post_id, dc.depth, dc.is_hidden, dc.is_valid,
        dc.child_limit
      FROM deeper_children dc
    ),
    walk_meta AS MATERIALIZED (SELECT (count(*) >= ${maxRows}) AS hit_max_rows FROM kept_children),
    head_child_counts AS (
      SELECT kc.head_ordinal, count(*) AS child_count FROM kept_children kc GROUP BY kc.head_ordinal
    ),
    parent_child_counts AS (
      SELECT kc.parent_post_id, count(*) AS child_count FROM kept_children kc GROUP BY kc.parent_post_id
    ),
    nodes AS MATERIALIZED (
      SELECT h.head_ordinal, h.id, h.parent_post_id, h.depth, h.is_hidden, h.is_valid,
        (h.head_ordinal > ${headLimit}) AS is_sentinel, COALESCE(eh.child_limit, 0) AS child_limit
      FROM heads h
      LEFT JOIN expandable_heads eh ON eh.head_ordinal = h.head_ordinal
      UNION ALL
      SELECT kc.head_ordinal, kc.id, kc.parent_post_id, kc.depth, kc.is_hidden, kc.is_valid,
        false AS is_sentinel, kc.child_limit
      FROM kept_children kc
    ),
    annotated_nodes AS (
      SELECT n.head_ordinal, n.id, n.parent_post_id, n.depth, n.is_valid, n.is_sentinel,
        (NOT n.is_sentinel AND NOT n.is_valid
          AND (n.is_hidden OR n.depth >= ${maxDepth} OR wm.hit_max_rows
            OR COALESCE(hcc.child_count, 0) >= ${maxChildrenPerHead}
            OR COALESCE(pcc.child_count, 0) >= n.child_limit)
          AND NOT EXISTS (
            SELECT 1 FROM kept_children kc WHERE kc.parent_post_id = n.id AND kc.is_valid
          )) AS needs_lookdown
      FROM nodes n
      CROSS JOIN walk_meta wm
      LEFT JOIN head_child_counts hcc ON hcc.head_ordinal = n.head_ordinal
      LEFT JOIN parent_child_counts pcc ON pcc.parent_post_id = n.id
    )
    SELECT an.head_ordinal, an.id, an.parent_post_id, an.depth, an.is_valid, an.is_sentinel,
      COALESCE(look_down_result.keep, false) AS boundary_keep
    FROM annotated_nodes an `)
  statement.append(
    buildLookDownKeepLateral('an.id', rootId, eligibility, lookDownLimits, sql`an.needs_lookdown`),
  )
  statement.append(sql`
    ORDER BY an.head_ordinal, an.depth, an.id`)
  const { rows } = await read<DescendantRow>(statement)
  return rows
}
