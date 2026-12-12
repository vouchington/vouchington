import { read } from '@data-stores/psql'
import { buildDirectPostEligibilityFilter } from '@modules/feed-query-builders'
import sql from 'sql-template-strings'

// The raw series key identifies a potentially hidden post. Derive a viewer-local UUID
// for management and pagination, always resolving it within the caller's active rows.
function managementId(userId: string) {
  return sql`overlay(overlay(left(encode(sha256(uuid_send(${userId}::uuid) ||
      uuid_send(object_id)), 'hex'), 32) placing '8' from 13 for 1) placing 'a' from 17 for 1)::uuid`
}

// Both streams use the same key order. A series in the first N of the union
// must be in the first N of every stream it belongs to.
function pageFilter(userId: string, options: { limit: number; afterId?: string }) {
  const query = sql` WHERE subject_id = ${userId} AND deleted_at IS NULL`
  if (options.afterId)
    query
      .append(sql` AND `)
      .append(managementId(userId))
      .append(sql` > ${options.afterId}::uuid`)
  return query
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
  const query = sql`/* listSeriesRelationships */ WITH follows AS (
      SELECT object_id, created_at AS followed_at, `
    .append(managementId(userId))
    .append(sql` AS id FROM relation__user__follow__experience_series`)
    .append(pageFilter(userId, options))
    .append(sql` ORDER BY id LIMIT ${options.limit + 1}), subscriptions AS (
      SELECT object_id, created_at AS subscribed_at, `)
    .append(managementId(userId))
    .append(sql` AS id FROM relation__user__subscribe__experience_series`)
    .append(pageFilter(userId, options))
    .append(sql` ORDER BY id LIMIT ${options.limit + 1}), page AS (
      SELECT id, object_id, followed_at, subscribed_at
      FROM follows FULL JOIN subscriptions USING (id, object_id)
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
  const query = sql`/* resolveSeriesRelationship */ SELECT object_id FROM `
    .append(
      predicate === 'follow'
        ? sql`relation__user__follow__experience_series`
        : sql`relation__user__subscribe__experience_series`,
    )
    .append(sql` WHERE subject_id = ${userId} AND deleted_at IS NULL AND `)
    .append(managementId(userId))
    .append(sql` = ${id}::uuid LIMIT 1`)
  const {
    rows: [target],
  } = await read<{ object_id: string }>(query, { readOnly: false })
  return target?.object_id
}
