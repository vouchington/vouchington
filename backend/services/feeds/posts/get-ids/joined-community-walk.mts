import sql, { type SQLStatement } from 'sql-template-strings'
import { getMinUuidv7ForDate } from '@modules/utils/ids'
import type { PostFeedPageQueryOptions } from './page-options.mts'

/**
 * Newest posts of the joined communities, read from each community's own index range.
 *
 * Every community reads one page. The communities that filled it then share the inspected-row cap,
 * so a busy one gets the rows that quiet ones leave. Half of the cap is split by how often they
 * post, so a busy one reaches further back. The other half is split evenly, so a burst in one
 * community cannot take the rows of the others. A community that used all its rows may have older
 * posts that were not read, so the merged walk stops at the newest such stopping point: every
 * joined post above it has been read. That keeps plain newest-first order, and a page reads at most
 * about the cap plus one page per community.
 */
export function appendJoinedCommunityWalkCTEs(
  query: SQLStatement,
  options: PostFeedPageQueryOptions,
  inspectedRowCap: number,
): void {
  const pageRows = options.safeLimit + 1
  query.append(sql`, community_first_posts AS MATERIALIZED (
    SELECT joined_communities.community_id, community_posts.id, community_posts.created_at,
      community_posts.position
    FROM joined_communities
    CROSS JOIN LATERAL (
      SELECT posts.id, posts.created_at, row_number() OVER (ORDER BY posts.id DESC) AS position
      FROM posts
      WHERE posts.community_id = joined_communities.community_id`)
  appendWalkFilters(query, options)
  query.append(sql`
      ORDER BY posts.id DESC
      LIMIT ${pageRows}
    ) community_posts
  ), community_share AS MATERIALIZED (
    SELECT filled.community_id, filled.id AS last_id,
      ceil(${inspectedRowCap}::numeric / 2 * (
        1::numeric / count(*) OVER () + filled.rate / sum(filled.rate) OVER ()
      ))::int AS max_posts
    FROM (
      SELECT community_first_posts.community_id, community_first_posts.id,
        1 / GREATEST(extract(epoch FROM newest.created_at - community_first_posts.created_at), 1)
          AS rate
      FROM community_first_posts
      CROSS JOIN (SELECT max(created_at) AS created_at FROM community_first_posts) newest
      WHERE community_first_posts.position = ${pageRows}
    ) filled
  ), community_next_posts AS MATERIALIZED (
    SELECT community_posts.id, community_posts.created_at,
      community_posts.position = community_share.max_posts AS is_stop
    FROM community_share
    CROSS JOIN LATERAL (
      SELECT posts.id, posts.created_at, row_number() OVER (ORDER BY posts.id DESC) AS position
      FROM posts
      WHERE posts.community_id = community_share.community_id
        AND posts.id < community_share.last_id`)
  appendWalkFilters(query, options)
  query.append(sql`
      ORDER BY posts.id DESC
      LIMIT community_share.max_posts
    ) community_posts
  ), community_walk AS MATERIALIZED (
    SELECT community_first_posts.id, community_first_posts.created_at FROM community_first_posts
    UNION ALL
    SELECT community_next_posts.id, community_next_posts.created_at FROM community_next_posts
  ), community_walk_stop AS MATERIALIZED (
    SELECT community_next_posts.id FROM community_next_posts
    WHERE community_next_posts.is_stop
    ORDER BY community_next_posts.id DESC LIMIT 1
  )`)
}

function appendWalkFilters(
  query: SQLStatement,
  { cursor, cutoff, eligibilityOptions }: PostFeedPageQueryOptions,
): void {
  query.append(sql` AND posts.deleted_at IS NULL`)
  // Comments carry their post's community, so a busy thread would use up the rows.
  if (!eligibilityOptions.postTypes?.includes('comment'))
    query.append(sql` AND posts.post_type <> 'comment'`)
  if (cutoff) query.append(sql` AND posts.id >= ${getMinUuidv7ForDate(cutoff)}::uuid`)
  if (cursor?.sort === 'new') query.append(sql` AND posts.id < ${cursor.id}::uuid`)
}

/** The merged walk, in the column order of `inspected_deliveries`. */
export function buildJoinedCommunityDeliveryKeys(inspectedRowCap: number): SQLStatement {
  return sql`SELECT community_walk.id AS result_id, community_walk.id AS entity_id,
    community_walk.created_at AS sort_at, NULL::float8 AS hot_score, NULL::float8 AS best_score,
    'direct'::text AS delivery_type, NULL::uuid AS shared_by_id, NULL::timestamptz AS shared_at,
    NULL::uuid AS direct_author_id
  FROM community_walk
  WHERE NOT EXISTS (
    SELECT 1 FROM community_walk_stop WHERE community_walk_stop.id > community_walk.id
  )
  ORDER BY community_walk.id DESC LIMIT ${inspectedRowCap}`
}
