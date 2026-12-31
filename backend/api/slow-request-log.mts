import type { IncomingMessage, ServerResponse } from 'node:http'
import { performance } from 'node:perf_hooks'
import onError from '@modules/on-error'
import { startRequestQueryStats } from '@modules/utils/request-context'
import type { RequestQueryStats } from '@modules/utils/request-query-stats'

// A constant rather than DynamicConfig: it only decides what gets logged, and no existing config
// covers it. One second is well past a healthy API response, so lines stay rare.
export const SLOW_REQUEST_THRESHOLD_MS = 1000
const LOGGED_QUERY_ANNOTATIONS = 5

export type SlowRequestLogOptions = {
  thresholdMs?: number
  now?: () => number
  log?: (line: string) => void
}

/**
 * Logs one line for each request that took at least the threshold, measured until the response
 * closed so that streamed work counts. The line carries the route pattern and query annotation
 * names only: never the path, query string, ids, caller or SQL. Event streams stay open by design
 * and are never logged. Runs inside the request context store.
 */
export function createSlowRequestLogListener<Result>(
  listener: (req: IncomingMessage, res: ServerResponse) => Result,
  getRoutePattern: (req: IncomingMessage) => string | undefined,
  options: SlowRequestLogOptions = {},
): (req: IncomingMessage, res: ServerResponse) => Result {
  const {
    thresholdMs = SLOW_REQUEST_THRESHOLD_MS,
    now = () => performance.now(),
    log = line => console.log(line),
  } = options

  return (req, res) => {
    const startedAt = now()
    const stats = startRequestQueryStats()
    let firstByteMs: number | undefined
    const writeHead = res.writeHead
    // oxlint-disable-next-line no-mistakes/no-object-mutation -- Node reports no event when headers are written, so this response's writeHead is wrapped to time the first byte.
    res.writeHead = function (this: ServerResponse, ...args: Parameters<typeof writeHead>) {
      firstByteMs ??= now() - startedAt
      return writeHead.apply(this, args)
    } as typeof writeHead
    res.once('close', () => {
      try {
        const totalMs = now() - startedAt
        if (totalMs < thresholdMs) return
        if (String(res.getHeader('content-type') ?? '').startsWith('text/event-stream')) return
        log(
          formatSlowRequestLine({
            method: req.method ?? 'GET',
            route: getRoutePattern(req) ?? 'unmatched',
            status: res.headersSent ? res.statusCode : undefined,
            aborted: !res.writableFinished,
            totalMs,
            firstByteMs,
            stats,
          }),
        )
      } catch (err) {
        onError(err instanceof Error ? err : new Error(String(err)))
      }
    })
    return listener(req, res)
  }
}

function formatSlowRequestLine(request: {
  method: string
  route: string
  status: number | undefined
  aborted: boolean
  totalMs: number
  firstByteMs: number | undefined
  stats: RequestQueryStats | undefined
}): string {
  const queries = [...(request.stats ?? [])]
  const queryCount = queries.reduce((sum, [, query]) => sum + query.count, 0)
  const summedQueryMs = queries.reduce((sum, [, query]) => sum + query.summedMs, 0)
  const slowest = queries
    .toSorted(([, a], [, b]) => b.summedMs - a.summedMs)
    .slice(0, LOGGED_QUERY_ANNOTATIONS)
    .map(([name, { count, summedMs }]) => `${name}:${count}x:${Math.round(summedMs)}ms`)
  return [
    `[slow-request] ${request.method} ${request.route}`,
    `status=${request.status ?? '-'}`,
    ...(request.aborted ? ['client_aborted=true'] : []),
    `total_ms=${Math.round(request.totalMs)}`,
    `first_byte_ms=${request.firstByteMs === undefined ? '-' : Math.round(request.firstByteMs)}`,
    `queries=${queryCount}`,
    `summed_query_ms=${Math.round(summedQueryMs)}`,
    `slowest_queries=${slowest.join(',') || '-'}`,
  ].join(' ')
}
