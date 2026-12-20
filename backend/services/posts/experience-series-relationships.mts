import { read, type QueryOptions } from '@data-stores/psql'
import { buildDirectPostEligibilityFilter } from '@modules/feed-query-builders'
import sql from 'sql-template-strings'

interface PageOptions {
  limit: number
  after?: { timestamp: string; id: string }
}

function pageFilter(userId: string, options: PageOptions) {
  const query = sql` WHERE current_relation.subject_id = ${userId} AND current_relation.deleted_at IS NULL`
  if (options.after)
    query.append(sql`
    AND (current_relation.created_at,current_relation.management_key) < (${options.after.timestamp}::timestamptz,${options.after.id}::uuid)`)
  return query
}

interface SeriesRelationship {
  id: string
  cursor_date: string
  title: string | null
  declared_language: string | null
  lingua_rs_detected_language: string | null
  followed_at: Date | null
  subscribed_at: Date | null
}

export async function listSeriesRelationships(
  userId: string,
  options: PageOptions,
  db: QueryOptions = {},
) {
  // Only the more recent relationship emits the series. Follow wins ties.
  // Compare against the other relationship even if it precedes this page's cursor.
  const query = sql`/* listSeriesRelationships */ WITH follows AS (
    SELECT current_relation.management_key AS id, current_relation.object_id,
            current_relation.created_at AS sort_date, current_relation.created_at AS followed_at,
            other.created_at AS subscribed_at
      FROM relation__user__follow__experience_series current_relation
      LEFT JOIN relation__user__subscribe__experience_series other
        ON other.subject_id = current_relation.subject_id AND other.object_id = current_relation.object_id
        AND other.deleted_at IS NULL
      `
    .append(pageFilter(userId, options))
    .append(sql` AND (other.created_at IS NULL OR current_relation.created_at >= other.created_at)
      ORDER BY current_relation.created_at DESC, current_relation.management_key DESC LIMIT ${options.limit + 1}), subscriptions AS (
    SELECT current_relation.management_key, current_relation.object_id, current_relation.created_at AS sort_date,
            other.created_at AS followed_at, current_relation.created_at AS subscribed_at
      FROM relation__user__subscribe__experience_series current_relation
      LEFT JOIN relation__user__follow__experience_series other
        ON other.subject_id = current_relation.subject_id AND other.object_id = current_relation.object_id
        AND other.deleted_at IS NULL
      `)
    .append(pageFilter(userId, options))
    .append(sql` AND (other.created_at IS NULL OR current_relation.created_at > other.created_at)
      ORDER BY current_relation.created_at DESC, current_relation.management_key DESC LIMIT ${options.limit + 1})
      , page AS (
      SELECT id, object_id, sort_date, followed_at, subscribed_at FROM follows
      UNION ALL
      SELECT management_key, object_id, sort_date, followed_at, subscribed_at FROM subscriptions
      ORDER BY sort_date DESC, id DESC LIMIT ${options.limit + 1}
    )
    SELECT page.id, page.followed_at, page.subscribed_at, visible.title,
      visible.declared_language, visible.lingua_rs_detected_language,
      to_char(page.sort_date AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_date
    FROM page LEFT JOIN LATERAL (
      SELECT member.title, member.declared_language, member.lingua_rs_detected_language
      FROM posts member
      WHERE member.experience_series_id = page.object_id AND member.id >= page.object_id AND `)
    .append(
      buildDirectPostEligibilityFilter('member', 'member', {
        currentUserId: userId,
        isModerationStaff: false,
      }),
    ).append(sql` ORDER BY member.id ASC LIMIT 1
    ) visible ON TRUE ORDER BY page.sort_date DESC, page.id DESC`)
  const { rows } = await read<SeriesRelationship>(query, { ...db, readOnly: false })
  return { results: rows.slice(0, options.limit), hasNextPage: rows.length > options.limit }
}

export async function resolveSeriesRelationship(
  userId: string,
  id: string,
  predicate: 'follow' | 'subscribe',
  db: QueryOptions = {},
) {
  const query = sql`/* resolveSeriesRelationship */ SELECT object_id FROM `
    .append(
      predicate === 'follow'
        ? sql`relation__user__follow__experience_series`
        : sql`relation__user__subscribe__experience_series`,
    )
    .append(
      sql` WHERE subject_id = ${userId} AND deleted_at IS NULL AND management_key = ${id}::uuid LIMIT 1`,
    )
  const {
    rows: [target],
  } = await read<{ object_id: string }>(query, { ...db, readOnly: false })
  return target?.object_id
}
