import { createSearchCache } from '@services/entity-cache/search-cache'
import { getUrlsByIdCachedBatch } from '@services/entity-fetch/get'
import { clampLimit } from '@services/pagination'
import { read } from '@data-stores/psql'
import { sliceRawKeysetPage } from '@vouchington/pagination'
import { getMinUuidv7ForDate } from '@modules/utils'
import assert from 'http-assert'
import type { ViewUrl } from '@services/urls/types'
import { getWebSearchChunkCap } from './config.mts'
import {
  decodeWebSearchCursor,
  encodeWebSearchCursor,
  getWebSearchCursorScope,
  type WebSearchCursor,
} from './cursor.mts'
import { buildWebSearchQuery } from './query.mts'
import { parseWebSearchQuery, reverseHostnameLabels } from './site-operator.mts'
import type { WebSearchOptions, WebSearchResponse, WebSearchResult } from './types.mts'

type WebSearchRow = ViewUrl & {
  cursor_trust: number
  cursor_score: number | null
  snippet: string | null
  match_type: 'content' | 'url'
}

/** Text needs 3 characters to search; a site alone lists that site's pages. */
export function canSearchWeb(query: string): boolean {
  const { text, site } = parseWebSearchQuery(query)
  return text.length >= 3 || (text === '' && site !== null)
}

export function toLikeQuery(text: string): string {
  return `%${text.replace(/[\\%_]/g, '\\$&')}%`
}

/**
 * Full-text search over crawled pages and URL-string match.
 *
 * Validity and freshness conditions stay inside the ranked chunk walk. Only the top
 * `chunk_cap` chunks by rank compete for the best chunk per URL; a URL matched only below that
 * cap can still appear as a URL match.
 */
export async function searchWeb(options: WebSearchOptions): Promise<WebSearchResponse> {
  const { text, site } = parseWebSearchQuery(options.query)
  assert(canSearchWeb(options.query), 400, 'Web search query must be at least 3 characters')

  const scope = getWebSearchCursorScope(options.query.trim(), options.sort)
  const cursor = options.after === undefined ? null : decodeWebSearchCursor(options.after, scope)
  const recentCrawlCutoffId = getMinUuidv7ForDate(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000))
  const safeLimit = Math.trunc(clampLimit(options.limit, 100))

  const { rows } = await read(
    buildWebSearchQuery({
      trusted: options.sort === 'trusted',
      trust: cursor?.trust ?? null,
      query: text,
      likeQuery: text ? toLikeQuery(text) : null,
      reversedSite: site && reverseHostnameLabels(site),
      recentCrawlCutoffId,
      chunkCap: getWebSearchChunkCap(),
      fetchLimit: safeLimit + 1,
      contentScore: cursor?.tier === 'content' ? cursor.score : null,
      contentId: cursor?.tier === 'content' ? cursor.id : null,
      skipContent: cursor?.tier === 'url',
      urlCursorId: cursor?.tier === 'url' ? cursor.id : null,
    }),
  )

  const { window, hasMore } = sliceRawKeysetPage(rows as WebSearchRow[], safeLimit)
  const results: WebSearchResult[] = window.map(
    ({ cursor_trust: _trust, cursor_score: _score, snippet, match_type, ...url }) => ({
      url: url as ViewUrl,
      snippet,
      match_type,
    }),
  )
  const cursorFor = (row: WebSearchRow): string => encodeWebSearchCursor(toCursor(row), scope)

  return {
    results,
    page_info: {
      has_next_page: hasMore,
      start_cursor: window[0] ? cursorFor(window[0]) : null,
      end_cursor: hasMore && window.at(-1) ? cursorFor(window.at(-1)!) : null,
    },
  }
}

function toCursor(row: WebSearchRow): WebSearchCursor {
  return row.match_type === 'content' && row.cursor_score !== null
    ? { trust: row.cursor_trust, tier: 'content', score: row.cursor_score, id: row.id }
    : { trust: row.cursor_trust, tier: 'url', id: row.id }
}

// Fills from the read replica on purpose: see "Search/List Cache" in the Tier 3 cache reference.
const searchWebRefsCached = createSearchCache(
  'web_search_anon',
  async (options: WebSearchOptions) => {
    const { results, page_info } = await searchWeb(options)
    return {
      refs: results.map(({ url, snippet, match_type }) => ({ id: url.id, snippet, match_type })),
      page_info,
    }
  },
)

/** Signed-out web search: cached ids and snippets, current URL rows read by ID in one batch. */
export async function searchWebCached(options: WebSearchOptions): Promise<WebSearchResponse> {
  const { refs, page_info } = await searchWebRefsCached(options)
  const urls = await getUrlsByIdCachedBatch(refs.map(ref => ref.id))
  return {
    results: refs.flatMap(({ snippet, match_type }, index) => {
      const url = urls[index]
      return url && !url.hostname.is_blocked ? [{ url, snippet, match_type }] : []
    }),
    page_info,
  }
}
