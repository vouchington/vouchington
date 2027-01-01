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

function buildFrontierAllocationSql(
  sourceSql: 'walk' | 'walk_rows',
  byDepth: boolean,
  maxDepth: number,
  maxChildrenPerHead: number,
  maxRows: number,
): SQLStatement {
  const f2Part = byDepth ? 'PARTITION BY f2.depth' : ''
  const part = byDepth ? 'PARTITION BY w.depth' : ''
  const fOrd = byDepth
    ? 'PARTITION BY w.depth ORDER BY w.head_ordinal, w.id'
    : 'ORDER BY w.head_ordinal, w.id'
  const hPart = byDepth ? 'PARTITION BY w.depth, w.head_ordinal' : 'PARTITION BY w.head_ordinal'
  const rOrd = byDepth ? 'PARTITION BY f2.depth ORDER BY f2.f_ord' : 'ORDER BY f2.f_ord'
  return sql`
    SELECT f2.head_ordinal, f2.id, f2.depth, f2.total_used, f2.head_used,
      (f2.pass1 + CASE
        WHEN f2.pass1 < f2.p_cap AND f2.avail > sum(f2.pass1) OVER (`
    .append(f2Part)
    .append(sql`) THEN LEAST(f2.p_cap - f2.pass1,
          ((f2.avail - sum(f2.pass1) OVER (`)
    .append(f2Part)
    .append(sql`))::integer / NULLIF(sum(CASE WHEN f2.pass1 < f2.p_cap THEN 1 ELSE 0 END) OVER (`)
    .append(f2Part)
    .append(sql`)::integer, 0))
          + CASE WHEN sum(CASE WHEN f2.pass1 < f2.p_cap THEN 1 ELSE 0 END) OVER (`)
    .append(rOrd)
    .append(sql`)::integer <= ((f2.avail - sum(f2.pass1) OVER (`)
    .append(f2Part)
    .append(sql`))::integer % NULLIF(sum(CASE WHEN f2.pass1 < f2.p_cap THEN 1 ELSE 0 END) OVER (`)
    .append(f2Part)
    .append(sql`)::integer, 0)) THEN 1 ELSE 0 END)
        ELSE 0 END)::integer AS row_limit
    FROM (
      SELECT f1.*,
        ((f1.head_avail / f1.h_count) + CASE WHEN f1.h_ord <= (f1.head_avail % f1.h_count) THEN 1 ELSE 0 END)::integer AS p_cap,
        LEAST((f1.head_avail / f1.h_count) + CASE WHEN f1.h_ord <= (f1.head_avail % f1.h_count) THEN 1 ELSE 0 END,
          (f1.avail / f1.f_count) + CASE WHEN f1.f_ord <= (f1.avail % f1.f_count) THEN 1 ELSE 0 END)::integer AS pass1
      FROM (
        SELECT w.head_ordinal, w.id, w.depth, w.total_used, w.head_used,
          (${maxRows}::integer - w.total_used) AS avail, (${maxChildrenPerHead}::integer - w.head_used) AS head_avail,
          count(*) OVER (`)
    .append(part)
    .append(sql`)::integer AS f_count, row_number() OVER (`)
    .append(fOrd)
    .append(sql`)::integer AS f_ord,
          count(*) OVER (`)
    .append(hPart)
    .append(sql`)::integer AS h_count, row_number() OVER (`)
    .append(hPart)
    .append(sql` ORDER BY w.id)::integer AS h_ord
        FROM `)
    .append(sourceSql).append(sql` w
        WHERE NOT w.is_hidden AND w.depth < ${maxDepth}
          AND w.total_used < ${maxRows} AND w.head_used < ${maxChildrenPerHead}
      ) f1
    ) f2`)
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
  const lookDownLimits = getCommentLookDownLimits()
  const statement = sql`/* getVisibleCommentDescendantIdsPage */
    WITH RECURSIVE head_candidates AS MATERIALIZED (
      SELECT p.id, p.parent_post_id, p.deleted_at, p.approved_at, p.created_by_id
      FROM posts p
      JOIN posts access_post ON access_post.id = ${rootId}
      WHERE p.root_post_id IS NOT DISTINCT FROM ${rootId}
        AND p.parent_post_id = ${startId} AND p.post_type = 'comment'`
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
    walk AS (
      SELECT h.head_ordinal, h.id, h.parent_post_id, 1 AS depth, h.is_hidden, h.is_valid,
        0::integer AS total_used, 0::integer AS head_used, 0::integer AS parent_limit
      FROM heads h WHERE h.head_ordinal <= ${headLimit}
      UNION ALL
      SELECT f3.head_ordinal, c.id, c.parent_post_id, f3.depth + 1, c.is_hidden, c.is_valid,
        (f3.total_used + count(*) OVER ())::integer AS total_used,
        (f3.head_used + count(*) OVER (PARTITION BY f3.head_ordinal))::integer AS head_used,
        f3.row_limit AS parent_limit
      FROM (`)
  statement.append(buildFrontierAllocationSql('walk', false, maxDepth, maxChildrenPerHead, maxRows))
  statement.append(sql`) f3
      CROSS JOIN LATERAL (
        SELECT p.id, p.parent_post_id, `)
  appendIsHiddenSql(statement, 'p', currentUserId)
  statement.append(sql` AS is_hidden, `)
  statement.append(buildCommentIsValidSql('p', eligibility))
  statement.append(sql` AS is_valid
        FROM posts p
        WHERE p.root_post_id IS NOT DISTINCT FROM ${rootId}
          AND p.parent_post_id = f3.id AND p.id > f3.id AND p.post_type = 'comment'
        ORDER BY p.id LIMIT f3.row_limit
      ) c
      WHERE f3.row_limit > 0
    ),
    walk_rows AS MATERIALIZED (
      SELECT head_ordinal, id, parent_post_id, depth, is_hidden, is_valid,
        total_used, head_used, parent_limit FROM walk
    ),
    parent_stats AS (
      SELECT wr.parent_post_id, count(*)::integer AS child_count,
        max(wr.parent_limit)::integer AS allocated_limit, bool_or(wr.is_valid) AS has_valid_child
      FROM walk_rows wr WHERE wr.depth >= 2 GROUP BY wr.parent_post_id
    ),
    frontier_limits AS (`)
  statement.append(
    buildFrontierAllocationSql('walk_rows', true, maxDepth, maxChildrenPerHead, maxRows),
  )
  statement.append(sql`),
    annotated_nodes AS (
      SELECT wr.head_ordinal, wr.id, wr.parent_post_id, wr.depth, wr.is_valid, false AS is_sentinel,
        (NOT wr.is_valid AND NOT COALESCE(ps.has_valid_child, false)
          AND (wr.is_hidden OR wr.depth >= ${maxDepth} OR wr.total_used >= ${maxRows}
            OR wr.head_used >= ${maxChildrenPerHead}
            OR COALESCE(ps.child_count, 0) >= COALESCE(ps.allocated_limit, fl.row_limit, 0))) AS needs_lookdown
      FROM walk_rows wr
      LEFT JOIN parent_stats ps ON ps.parent_post_id = wr.id
      LEFT JOIN frontier_limits fl ON fl.id = wr.id
      UNION ALL
      SELECT h.head_ordinal, h.id, h.parent_post_id, 1 AS depth, h.is_valid,
        true AS is_sentinel, false AS needs_lookdown
      FROM heads h WHERE h.head_ordinal > ${headLimit}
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
