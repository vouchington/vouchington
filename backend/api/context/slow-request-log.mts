import type { IncomingMessage, ServerResponse } from 'node:http'
import { performance } from 'node:perf_hooks'
import onError from '@modules/on-error'
import { isProductionEnvironment } from '@ts-shared/deploy-environment'
import { logger, type LogFields } from '@ts-shared/utils/logger'
import { isUUID } from '@modules/utils/ids'
import { startRequestQueryStats } from '@modules/utils/request-context'
import type { RequestQueryStats } from '@modules/utils/request-query-stats'
import { isSSEResponse } from '../sse-helpers.mts'
import { appendServerTiming } from './server-timing.mts'

// A constant rather than DynamicConfig: it only decides what gets logged, and no existing config
// covers it. One second is well past a healthy API response, so lines stay rare.
export const SLOW_REQUEST_THRESHOLD_MS = 1000
const LOGGED_QUERY_ANNOTATIONS = 5

export type SlowRequestLogOptions = {
  thresholdMs?: number
  now?: () => number
  log?: (message: string, fields: LogFields) => void
}

/**
 * Logs one record for each request that took at least the threshold, measured until the response
 * closed so that streamed work counts. The record carries the route pattern, the `x-request-id`
 * header and query annotation names only: never the path, query string, entity ids, caller or SQL.
 * Event streams stay open by design and are never logged. Runs inside the request context store.
 *
 * Outside production, every response that is not an event stream also gets a `Server-Timing` header,
 * whatever the threshold: time to first byte, and the summed time and count of the queries finished
 * by `writeHead`.
 */
export function createSlowRequestLogListener<Result>(
  listener: (req: IncomingMessage, res: ServerResponse) => Result,
  getRoutePattern: (req: IncomingMessage) => string | undefined,
  options: SlowRequestLogOptions = {},
): (req: IncomingMessage, res: ServerResponse) => Result {
  const {
    thresholdMs = SLOW_REQUEST_THRESHOLD_MS,
    now = () => performance.now(),
    log = logger.info,
  } = options

  const sendServerTiming = !isProductionEnvironment()

  return (req, res) => {
    const startedAt = now()
    const stats = startRequestQueryStats()
    let firstByteMs: number | undefined
    const writeHead = res.writeHead
    // oxlint-disable-next-line no-mistakes/no-object-mutation -- Node reports no event when headers are written, so this response's writeHead is wrapped to time the first byte and add Server-Timing.
    res.writeHead = function (this: ServerResponse, ...args: Parameters<typeof writeHead>) {
      if (firstByteMs === undefined) {
        firstByteMs = now() - startedAt
        if (sendServerTiming) appendServerTiming(this, firstByteMs, stats)
      }
      return writeHead.apply(this, args)
    } as typeof writeHead
    res.once('close', () => {
      try {
        const totalMs = now() - startedAt
        if (totalMs < thresholdMs) return
        if (isSSEResponse(res)) return
        log(
          'Slow API request',
          slowRequestFields({
            method: req.method ?? 'GET',
            route: getRoutePattern(req) ?? 'unmatched',
            status: res.headersSent ? res.statusCode : undefined,
            aborted: !res.writableFinished,
            totalMs,
            firstByteMs,
            requestId: readRequestId(req),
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

// The Worker sets a UUID. Anything else is not logged, so a caller cannot put its own text in.
function readRequestId(req: IncomingMessage): string | null {
  const id = req.headers['x-request-id']
  return typeof id === 'string' && isUUID(id) ? id : null
}

function slowRequestFields(request: {
  method: string
  route: string
  status: number | undefined
  aborted: boolean
  totalMs: number
  firstByteMs: number | undefined
  requestId: string | null
  stats: RequestQueryStats | undefined
}): LogFields {
  const queries = [...(request.stats ?? [])]
  const queryCount = queries.reduce((sum, [, query]) => sum + query.count, 0)
  const summedQueryMs = queries.reduce((sum, [, query]) => sum + query.summedMs, 0)
  const slowest = queries
    .toSorted(([, a], [, b]) => b.summedMs - a.summedMs)
    .slice(0, LOGGED_QUERY_ANNOTATIONS)
    .map(([name, { count, summedMs }]) => ({ name, count, summed_ms: Math.round(summedMs) }))
  return {
    event: 'slow_api_request',
    method: request.method,
    route: request.route,
    status: request.status ?? null,
    client_aborted: request.aborted,
    total_ms: Math.round(request.totalMs),
    first_byte_ms: request.firstByteMs === undefined ? null : Math.round(request.firstByteMs),
    request_id: request.requestId,
    queries: queryCount,
    summed_query_ms: Math.round(summedQueryMs),
    slowest_queries: slowest,
  }
}
