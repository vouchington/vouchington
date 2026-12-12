import { read } from '@data-stores/psql'
import { buildDirectPostEligibilityFilter } from '@modules/feed-query-builders'
import sql from 'sql-template-strings'

// The raw series key identifies a potentially hidden post. Derive a viewer-local UUID
// for management and pagination, always resolving it within the caller's active rows.
function relationships(userId: string) {
  return sql`
    SELECT object_id, overlay(overlay(left(encode(sha256(uuid_send(${userId}::uuid) ||
      uuid_send(object_id)), 'hex'), 32) placing '8' from 13 for 1) placing 'a' from 17 for 1)::uuid AS id,
      max(followed_at) AS followed_at, max(subscribed_at) AS subscribed_at
    FROM (
      SELECT object_id, created_at AS followed_at, NULL::timestamptz AS subscribed_at
      FROM relation__user__follow__experience_series
      WHERE subject_id = ${userId} AND deleted_at IS NULL
      UNION ALL
      SELECT object_id, NULL, created_at
      FROM relation__user__subscribe__experience_series
      WHERE subject_id = ${userId} AND deleted_at IS NULL
    ) active GROUP BY object_id`
}

interface SeriesRelationship {
  id: string
  title: string | null
  followed_at: Date | null
  subscribed_at: Date | null
}

export async function listSeriesRelationships(
  userId: string,
  options: { limit: number; afterId?: string },
) {
  const query = sql`/* listSeriesRelationships */ WITH relationships AS (`
    .append(relationships(userId))
    .append(sql`), page AS (
      SELECT * FROM relationships WHERE ${options.afterId ?? null}::uuid IS NULL OR id > ${options.afterId ?? null}::uuid
      ORDER BY id LIMIT ${options.limit + 1}
    )
    SELECT page.id, page.followed_at, page.subscribed_at, visible.title
    FROM page LEFT JOIN LATERAL (
      SELECT member.title FROM posts member
      WHERE member.experience_series_id = page.object_id AND member.id >= page.object_id AND `)
    .append(
      buildDirectPostEligibilityFilter('member', 'member', {
        currentUserId: userId,
        isModerationStaff: false,
      }),
    ).append(sql` ORDER BY member.id ASC LIMIT 1
    ) visible ON TRUE ORDER BY page.id`)
  const { rows } = await read<SeriesRelationship>(query, { readOnly: false })
  return { results: rows.slice(0, options.limit), hasNextPage: rows.length > options.limit }
}

export async function resolveSeriesRelationship(
  userId: string,
  id: string,
  predicate: 'follow' | 'subscribe',
) {
  const query = sql`/* removeSeriesRelationship */ SELECT object_id FROM (`.append(
    relationships(userId),
  ).append(sql`) relationships WHERE id = ${id} AND CASE WHEN ${predicate} = 'follow'
      THEN followed_at ELSE subscribed_at END IS NOT NULL LIMIT 1`)
  const {
    rows: [target],
  } = await read<{ object_id: string }>(query, { readOnly: false })
  return target?.object_id
}
