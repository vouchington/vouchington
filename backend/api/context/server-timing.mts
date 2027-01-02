import type { ServerResponse } from 'node:http'
import type { RequestQueryStats } from '@modules/utils/request-query-stats'
import { isSSEResponse } from '../sse-helpers.mts'

/**
 * Adds the `Server-Timing` header for a response whose headers are about to be written. The header is
 * public, so it carries totals only: never query names, routes, ids or cache keys. Event streams get
 * none.
 */
export function appendServerTiming(
  res: ServerResponse,
  firstByteMs: number,
  stats: RequestQueryStats | undefined,
): void {
  if (res.headersSent || isSSEResponse(res)) return
  const queries = [...(stats?.values() ?? [])]
  const queryCount = queries.reduce((sum, query) => sum + query.count, 0)
  const summedQueryMs = queries.reduce((sum, query) => sum + query.summedMs, 0)
  res.appendHeader(
    'Server-Timing',
    // Queries overlap, so the database figure is a sum and can exceed ttfb.
    `ttfb;dur=${firstByteMs.toFixed(1)}, db;dur=${summedQueryMs.toFixed(1)};desc="db summed, queries=${queryCount}"`,
  )
}
