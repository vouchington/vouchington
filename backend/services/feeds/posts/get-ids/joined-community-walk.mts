import sql, { type SQLStatement } from 'sql-template-strings'
import { getMinUuidv7ForDate } from '@modules/utils/ids'
import type { PostFeedPageQueryOptions } from './page-options.mts'

/**
 * Newest posts of the joined communities, read from each community's own index range.
 *
 * Every community reads the same share of the inspected-row cap, and at least one page. A
 * community that used its whole share may have older posts that were not read, so the merged walk
 * stops at the newest such stopping point: every joined post above it has been read. That keeps
 * plain newest-first order, and a page reads at most about the cap plus one page per community.
 */
export function appendJoinedCommunityWalkCTEs(
  query: SQLStatement,
  { cursor, cutoff, eligibilityOptions, safeLimit }: PostFeedPageQueryOptions,
  inspectedRowCap: number,
): void {
  query.append(sql`, community_share AS MATERIALIZED (
    SELECT GREATEST(${safeLimit + 1}::int,
      ceil(${inspectedRowCap}::numeric / GREATEST(count(*), 1))::int) AS max_posts
    FROM joined_communities
  ), community_walk AS MATERIALIZED (
    SELECT community_posts.id, community_posts.created_at, community_posts.position
    FROM joined_communities
    CROSS JOIN LATERAL (
      SELECT posts.id, posts.created_at, row_number() OVER (ORDER BY posts.id DESC) AS position
      FROM posts
      WHERE posts.community_id = joined_communities.community_id
        AND posts.deleted_at IS NULL`)
  // Comments carry their post's community, so a busy thread would use up the share.
  if (!eligibilityOptions.postTypes?.includes('comment'))
    query.append(sql` AND posts.post_type <> 'comment'`)
  if (cutoff) query.append(sql` AND posts.id >= ${getMinUuidv7ForDate(cutoff)}::uuid`)
  if (cursor?.sort === 'new') query.append(sql` AND posts.id < ${cursor.id}::uuid`)
  query.append(sql`
      ORDER BY posts.id DESC
      LIMIT (SELECT max_posts FROM community_share)
    ) community_posts
  ), community_walk_stop AS MATERIALIZED (
    SELECT community_walk.id FROM community_walk
    WHERE community_walk.position = (SELECT max_posts FROM community_share)
    ORDER BY community_walk.id DESC LIMIT 1
  )`)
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
