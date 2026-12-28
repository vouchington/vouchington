import { read } from '@data-stores/psql'
import { buildPageInfo, decodeUuidCursor, isNameCursor } from '@modules/pagination'
import type { PageInfo } from '@voucha/types/pagination'
import { buildSearchUrlHostnamesQueryBody } from './search-query.mts'
import type { ViewHostname } from './types.mts'
import type { SearchUrlHostnamesOptions } from './search-types.mts'
import { readHostnameCandidatePage } from './candidate-page.mts'
export type { SearchUrlHostnamesOptions } from './search-types.mts'

type HostnameCursorRow = Pick<ViewHostname, 'id' | 'hostname'> & { cursor_score: number }

function hostnamePage<T extends HostnameCursorRow>(
  all: T[],
  effectiveLimit: number,
  sort: SearchUrlHostnamesOptions['sort'],
) {
  const hasNextPage = all.length > effectiveLimit
  const results = all.slice(0, effectiveLimit)

  return {
    results,
    page_info: buildPageInfo(results, {
      hasNextPage,
      getCursor: h =>
        sort === 'trust' ? { score: h.cursor_score, id: h.id } : { name: h.hostname, id: h.id },
    }),
  }
}

export async function searchUrlHostnameIds(options: SearchUrlHostnamesOptions) {
  const { effectiveLimit, searchQuery } = buildSearchUrlHostnamesQueryBody(options, 'references')
  const { rows } = await read<HostnameCursorRow>(searchQuery)
  const { results, page_info } = hostnamePage(rows, effectiveLimit, options.sort)
  return { ids: results.map(row => row.id), page_info }
}

export async function searchUrlHostnames(
  options: SearchUrlHostnamesOptions = {},
): Promise<{ results: ViewHostname[]; page_info: PageInfo }> {
  const { effectiveLimit, searchQuery } = buildSearchUrlHostnamesQueryBody(options)
  const { rows } = await read<ViewHostname & HostnameCursorRow>(searchQuery)
  const { results, page_info } = hostnamePage(rows, effectiveLimit, options.sort)
  return {
    results: results.map(({ cursor_score: _cursorScore, ...hostname }) => hostname),
    page_info,
  }
}

export type SearchBlockedHostnamesOptions = {
  after?: string
  limit?: number
}

export async function searchBlockedHostnames(
  options: SearchBlockedHostnamesOptions = {},
): Promise<{ results: ViewHostname[]; page_info: PageInfo }> {
  const limit = Math.max(
    1,
    Math.min(100, Number.isFinite(options.limit) ? (options.limit as number) : 25),
  )
  const cursor = options.after
    ? decodeUuidCursor(options.after, isNameCursor, 'Invalid cursor format: expected name cursor')
    : undefined
  return readHostnameCandidatePage(limit, cursor)
}
