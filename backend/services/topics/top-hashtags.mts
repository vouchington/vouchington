import { read } from '@data-stores/psql'
import { normalizeHashtagQuery } from '@ts-shared/utils'
import { escapeLikePattern } from './search/query-builder-utils.mts'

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
}

export async function searchTopHashtags(options: {
  q?: string
  mapping?: TopHashtagMapping
  after?: TopHashtagCursor
  limit?: number
}): Promise<{ results: TopHashtagSearchResult[]; hasNextPage: boolean }> {
  const limit = Math.max(1, Math.min(100, options.limit ?? 25))
  const values: Array<string | number | Date> = []
  const filters: string[] = []
  const q = options.q ? normalizeHashtagQuery(options.q) : ''
  const pattern = q ? `$${values.push(`%${escapeLikePattern(q)}%`)}` : null
  if (options.mapping === 'linked') filters.push('active_topic.id IS NOT NULL')
  if (options.mapping === 'unlinked') filters.push('active_topic.id IS NULL')
  if (options.after) {
    filters.push(
      `(hashtags.item_count, hashtags.latest_content_at, hashtags.latest_content_id, hashtags.topic_alias_id) < ($${values.push(options.after.item_count)}, $${values.push(options.after.latest_content_at)}::timestamptz, $${values.push(options.after.latest_content_id)}::uuid, $${values.push(options.after.topic_alias_id)}::uuid)`,
    )
  }
  const pageLimit = `$${values.push(limit + 1)}`
  const order =
    'ORDER BY item_count DESC, latest_content_at DESC, latest_content_id DESC, topic_alias_id DESC'
  const page = (extra: readonly string[]) => {
    const conditions = [...filters, ...extra]
    return `
      SELECT
        hashtags.topic_alias_id,
        hashtags.display_hashtag AS hashtag,
        hashtags.item_count,
        hashtags.contributor_count,
        hashtags.latest_content_at,
        hashtags.latest_content_id,
        active_topic.id AS topic_id
      FROM mv_top_hashtags hashtags
      JOIN LATERAL (
        SELECT alias.alias, alias.topic_id
        FROM topic_aliases alias
        WHERE alias.id = hashtags.topic_alias_id
        LIMIT 1
      ) aliases ON TRUE
      LEFT JOIN topics active_topic
        ON active_topic.id = aliases.topic_id
        AND active_topic.deleted_at IS NULL
      ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
      ${order}
      LIMIT ${pageLimit}`
  }
  const textFilters = pattern
    ? [
        `(hashtags.display_hashtag ILIKE ${pattern} ESCAPE '\\' OR aliases.alias ILIKE ${pattern} ESCAPE '\\')`,
      ]
    : []
  // The extra text match detects overflow. Only complete sets supply the ID filter; otherwise
  // the ranked walk returns the page. GiST distance ordering streams matches up to the limit.
  // A scalar limit lets both plan modes cost the streaming scan before reaching the cap.
  const statement =
    pattern && /[a-z0-9]{3}/.test(q)
      ? `
    WITH display_matches AS MATERIALIZED (
      SELECT topic_alias_id FROM mv_top_hashtags
      WHERE display_hashtag ILIKE (SELECT ${pattern}::text) ESCAPE '\\'
      ORDER BY display_hashtag <-> (SELECT ${pattern}::text)
      LIMIT (SELECT ${pageLimit}::int + 1)
    ), alias_matches AS MATERIALIZED (
      SELECT id AS topic_alias_id FROM topic_aliases
      WHERE LOWER(alias) ILIKE (SELECT ${pattern}::text) ESCAPE '\\'
        AND (SELECT count(*) FROM display_matches) <= ${pageLimit}
      ORDER BY LOWER(alias) <-> (SELECT ${pattern}::text)
      LIMIT (SELECT ${pageLimit}::int + 1)
    ), complete_text_matches AS MATERIALIZED (
      SELECT (SELECT count(*) FROM display_matches) <= ${pageLimit}
        AND (SELECT count(*) FROM alias_matches) <= ${pageLimit} AS complete
    )
    (${page([
      '(SELECT complete FROM complete_text_matches)',
      `hashtags.topic_alias_id = ANY(ARRAY(
        SELECT topic_alias_id FROM display_matches
        UNION ALL
        SELECT topic_alias_id FROM alias_matches
      ))`,
    ])})
    UNION ALL
    (${page(['NOT (SELECT complete FROM complete_text_matches)', ...textFilters])})
    ${order}`
      : page(textFilters)
  const { rows } = await read<TopHashtagRow>(`/* searchTopHashtags */ ${statement}`, values)
  return {
    results: rows.slice(0, limit).map(row => ({
      ...row,
      item_count: Number(row.item_count),
      contributor_count: Number(row.contributor_count),
    })),
    hasNextPage: rows.length > limit,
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
