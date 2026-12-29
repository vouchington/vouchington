import { clampLimit } from '@services/pagination'
import { read } from '@data-stores/psql'
import sql, { type SQLStatement } from 'sql-template-strings'
import { buildPageInfo, decodeUuidCursor, isSimpleCursor } from '@modules/pagination'
import type { PageInfo } from '@voucha/types/pagination'
import assert from 'http-assert'
import { escapeLikePattern } from '@modules/search-utils'
import type { ViewUrl } from './types.mts'

export type SearchUrlsOptions = {
  query?: string
  hostnameId?: string
  contentTypeId?: string | number
  after?: string
  limit?: number
  excludeBlockedHostnames?: boolean
}

function buildUrlFilters(options: SearchUrlsOptions): SQLStatement[] {
  const { query, hostnameId, contentTypeId, after, excludeBlockedHostnames } = options
  const filters: SQLStatement[] = []
  const normalizedQuery = query?.trim()

  if (normalizedQuery) {
    assert(normalizedQuery.length >= 3, 400, 'URL search query must be at least 3 characters')
    // NOTE: idx_urls__url_trgm accelerates this pattern for queries with at least
    // 3 characters. Shorter queries may still fall back to a sequential scan.
    filters.push(sql`urls.url ILIKE ${`%${escapeLikePattern(normalizedQuery)}%`} ESCAPE '\\'`)
  }

  if (hostnameId) {
    filters.push(sql`urls.hostname_id = ${hostnameId}`)
  }

  if (contentTypeId !== undefined) {
    filters.push(sql`urls.media_type_id = ${contentTypeId}`)
  }

  if (after) {
    const cursor = decodeUuidCursor(
      after,
      isSimpleCursor,
      'Invalid cursor format: expected simple cursor',
    )

    filters.push(sql`urls.id < ${cursor.id}`)
  }

  if (excludeBlockedHostnames) {
    filters.push(sql`urls.hostname_id IN (SELECT id FROM url_hostnames WHERE (NOT is_blocked))`)
  }

  return filters
}

function appendWhereClauses(query: SQLStatement, filters: SQLStatement[]) {
  if (filters.length === 0) return
  query.append(sql` WHERE `)
  filters.forEach((filter, index) => {
    if (index > 0) query.append(sql` AND `)
    query.append(filter)
  })
}

function selectUrls(options: SearchUrlsOptions, limit: number) {
  const filters = buildUrlFilters(options)

  const query = sql`/* searchUrls */
    WITH limited_urls AS (
      SELECT urls.id
      FROM urls
  `
  appendWhereClauses(query, filters)
  query.append(sql`
      ORDER BY urls.id DESC
      LIMIT ${limit}
    )`)
  return query
}

/** Hostname panels need IDs only. The entity cache supplies the URL and current hostname. */
export async function searchUrlIds(options: SearchUrlsOptions): Promise<string[]> {
  const query = selectUrls(options, clampLimit(options.limit, 50))
  query.append(sql` SELECT id FROM limited_urls ORDER BY id DESC`)
  const { rows } = await read<{ id: string }>(query)
  return rows.map(row => row.id)
}

export async function searchUrls(options: SearchUrlsOptions = {}): Promise<{
  results: ViewUrl[]
  page_info: PageInfo
}> {
  const safeLimit = clampLimit(options.limit, 50)
  const query = selectUrls(options, safeLimit + 1)
  query.append(sql`
    SELECT view_urls.*
    FROM view_urls
    JOIN limited_urls ON limited_urls.id = view_urls.id
    ORDER BY limited_urls.id DESC
  `)

  const { rows } = await read(query)
  const urls = rows as ViewUrl[]

  const hasNextPage = urls.length > safeLimit
  const results = urls.slice(0, safeLimit)

  return {
    results,
    page_info: buildPageInfo(results, {
      hasNextPage,
      getCursor: result => ({ id: result.id }),
    }),
  }
}
