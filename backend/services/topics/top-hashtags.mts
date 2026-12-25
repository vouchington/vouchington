import { read, type QueryOptions } from '@data-stores/psql'
import { normalizeHashtagQuery } from '@ts-shared/utils'
import { escapeLikePattern } from './search/query-builder-utils.mts'
import { getTopicsWorkLimit, topicsWorkMaxValues } from './work-limits.mts'

export type TopHashtagMapping = 'all' | 'linked' | 'unlinked'

export type TopHashtag = {
  topic_alias_id: string
  hashtag: string
  item_count: number
  contributor_count: number
  latest_content_id: string
  topic_id: string | null
}

export type TopHashtagCursor = {
  item_count: number
  latest_content_at: Date | string
  latest_content_id: string
  topic_alias_id: string
}

export type TopHashtagSearchResult = TopHashtag & { latest_content_at: Date }

type TopHashtagRow = Omit<TopHashtagSearchResult, 'item_count' | 'contributor_count'> & {
  item_count: string | number
  contributor_count: string | number
  cursor_latest_content_at: string
  matches_filters: boolean
  reached_scan_cap: boolean
}

const rankOrder =
  'hashtags.item_count DESC, hashtags.latest_content_at DESC, hashtags.latest_content_id DESC, hashtags.topic_alias_id DESC'

export async function searchTopHashtags(
  options: {
    q?: string
    mapping?: TopHashtagMapping
    after?: TopHashtagCursor
    limit?: number
  },
  queryOptions?: QueryOptions,
): Promise<{
  results: TopHashtagSearchResult[]
  hasNextPage: boolean
  endCursor: TopHashtagCursor | null
}> {
  const limit = Math.max(1, Math.min(100, options.limit ?? 25))
  const values: Array<string | number | Date> = []
  const filters = ['aliases.id IS NOT NULL']
  const q = options.q ? escapeLikePattern(normalizeHashtagQuery(options.q)) : ''
  if (q) {
    filters.push(
      `(hashtags.display_hashtag ILIKE $${values.push(`%${q}%`)} ESCAPE '\\' OR aliases.alias ILIKE $${values.push(`%${q}%`)} ESCAPE '\\')`,
    )
  }
  if (options.mapping === 'linked') filters.push('active_topic.id IS NOT NULL')
  if (options.mapping === 'unlinked') filters.push('active_topic.id IS NULL')
  const after = options.after
    ? `WHERE (hashtags.item_count, hashtags.latest_content_at, hashtags.latest_content_id, hashtags.topic_alias_id) < ($${values.push(options.after.item_count)}, $${values.push(options.after.latest_content_at)}::timestamptz, $${values.push(options.after.latest_content_id)}::uuid, $${values.push(options.after.topic_alias_id)}::uuid)`
    : ''
  const cap = `LEAST($${values.push(getTopicsWorkLimit('top_hashtag_inspected_row_cap'))}::integer, $${values.push(topicsWorkMaxValues.top_hashtag_inspected_row_cap)}::integer)`
  // Keep the cap row as a continuation marker even when its alias is absent or filtered out.
  const { rows } = await read<TopHashtagRow>(
    `/* searchTopHashtags */
      SELECT
        hashtags.topic_alias_id,
        hashtags.display_hashtag AS hashtag,
        hashtags.item_count,
        hashtags.contributor_count,
        hashtags.latest_content_at,
        hashtags.latest_content_id,
        active_topic.id AS topic_id,
        hashtags.latest_content_at::text AS cursor_latest_content_at,
        matches_filters,
        reached_scan_cap
      FROM (
        SELECT topic_alias_id, display_hashtag, item_count, contributor_count,
          latest_content_at, latest_content_id,
          row_number() OVER (ORDER BY ${rankOrder}) AS inspected_position
        FROM mv_top_hashtags hashtags
        ${after}
        ORDER BY ${rankOrder}
        LIMIT ${cap}
      ) hashtags
      LEFT JOIN LATERAL (
        SELECT alias.id, alias.alias, alias.topic_id
        FROM topic_aliases alias
        WHERE alias.id = hashtags.topic_alias_id
        LIMIT 1
      ) aliases ON TRUE
      LEFT JOIN topics active_topic
        ON active_topic.id = aliases.topic_id
        AND active_topic.deleted_at IS NULL
        AND active_topic.merged_into_topic_id IS NULL
      CROSS JOIN LATERAL (
        SELECT (${filters.join(' AND ')}) AS matches_filters,
          hashtags.inspected_position = ${cap} AS reached_scan_cap
      ) eligibility
      WHERE matches_filters OR reached_scan_cap
      ORDER BY ${rankOrder}
      LIMIT $${values.push(limit + 1)}`,
    values,
    queryOptions,
  )
  const matches = rows.filter(row => row.matches_filters)
  const tail = rows.at(-1)
  // A matching lookahead must remain reachable. Otherwise resume after the inspected cap row.
  const continuation =
    matches.length > limit ? matches[limit - 1] : tail?.reached_scan_cap ? tail : undefined
  return {
    results: matches.slice(0, limit).map(row => ({
      topic_alias_id: row.topic_alias_id,
      hashtag: row.hashtag,
      item_count: Number(row.item_count),
      contributor_count: Number(row.contributor_count),
      latest_content_id: row.latest_content_id,
      latest_content_at: row.latest_content_at,
      topic_id: row.topic_id,
    })),
    hasNextPage: continuation !== undefined,
    endCursor: continuation
      ? {
          item_count: Number(continuation.item_count),
          latest_content_at: continuation.cursor_latest_content_at,
          latest_content_id: continuation.latest_content_id,
          topic_alias_id: continuation.topic_alias_id,
        }
      : null,
  }
}

export function topHashtagsCursorScope(options: {
  q?: string
  mapping?: TopHashtagMapping
}): string {
  return JSON.stringify({
    q: options.q ? normalizeHashtagQuery(options.q) : null,
    mapping: options.mapping ?? 'all',
  })
}
