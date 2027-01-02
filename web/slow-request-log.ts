import { Server, type IncomingMessage, type ServerResponse } from 'node:http'
import { performance } from 'node:perf_hooks'
import { getRequestMeta, type NextIncomingMessage } from 'next/dist/server/request-meta'
import { logger, type LogFields } from '@ts-shared/utils/logger'
import {
  apiCallStorage,
  createApiCallStats,
  type ApiCallStats,
} from './lib/api/server/api-call-timing'
import { shouldBypassProxyPath } from './lib/utils/routes'

export const DEFAULT_SLOW_PAGE_THRESHOLD_MS = 1000

const REQUEST_ID_PATTERN = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/iu

export type SlowPageLogOptions = {
  thresholdMs?: number
  now?: () => number
  log?: (message: string, fields: LogFields) => void
}

export function slowPageThresholdFromEnv(
  env: Record<string, string | undefined> = process.env,
): number {
  // SSM injects PLACEHOLDER for an unset value, which is not a number either.
  const value = env.SLOW_WEB_REQUEST_THRESHOLD_MS?.trim()
  return value && /^\d+$/u.test(value) ? Number(value) : DEFAULT_SLOW_PAGE_THRESHOLD_MS
}

/**
 * Logs one record for each page request that took at least the threshold, measured until the
 * response closed, and outside production adds a `Server-Timing` header to page responses. The
 * record carries the Next.js route pattern and coarse API routes only: never the URL, path, query
 * string, cookies or user data.
 *
 * Next exposes no hook that receives its server, so wrap `emit`, as
 * drain-connections-on-server-close.ts wraps `close`.
 */
export function logSlowPageRequests(options: SlowPageLogOptions = {}): void {
  const settings = {
    thresholdMs: options.thresholdMs ?? slowPageThresholdFromEnv(),
    now: options.now ?? (() => performance.now()),
    log: options.log ?? logger.info,
    sendServerTiming: !isProductionByEnvironment(),
  }
  const emit = Server.prototype.emit as (
    this: Server,
    event: string | symbol,
    ...args: unknown[]
  ) => boolean
  // oxlint-disable-next-line no-mistakes/no-object-mutation -- Next keeps its server private, so the prototype is the only place to see a request start.
  Server.prototype.emit = function timedEmit(
    this: Server,
    event: string | symbol,
    ...args: unknown[]
  ) {
    const calls =
      event === 'request'
        ? observePageRequest(args[0] as IncomingMessage, args[1] as ServerResponse, settings)
        : undefined
    if (!calls) return emit.call(this, event, ...args)
    return apiCallStorage.run(calls, () => emit.call(this, event, ...args))
  } as typeof Server.prototype.emit
}

// ENVIRONMENT only: web code may not use the API's `@ts-shared/deploy-environment`, whose NODE_ENV
// fallback reads every Next build as production.
function isProductionByEnvironment(): boolean {
  return process.env.ENVIRONMENT?.trim() === 'production'
}

type Settings = Required<SlowPageLogOptions> & { sendServerTiming: boolean }

/** Never throws: a request that cannot be observed is still served. */
function observePageRequest(
  req: IncomingMessage,
  res: ServerResponse,
  { thresholdMs, now, log, sendServerTiming }: Settings,
): ApiCallStats | undefined {
  try {
    // Read before Next rewrites `req.url`. Only the static asset check sees it.
    const [pathname = '/'] = (req.url ?? '/').split('?')
    if (shouldBypassProxyPath(pathname)) return undefined

    const startedAt = now()
    const calls = createApiCallStats()
    let firstByteMs: number | undefined
    let match: ReturnType<typeof readRouteMatch>
    const writeHead = res.writeHead
    // oxlint-disable-next-line no-mistakes/no-object-mutation -- Node reports no event when headers are written, so this response's writeHead is wrapped to time the first byte and add Server-Timing.
    res.writeHead = function (this: ServerResponse, ...args: Parameters<typeof writeHead>) {
      try {
        if (firstByteMs === undefined) {
          firstByteMs = now() - startedAt
          // Next can drop the match again while it renders an error page.
          match = readRouteMatch(req)
          if (sendServerTiming && isPageResponse(this, match)) {
            appendServerTiming(this, firstByteMs, calls)
          }
        }
      } catch (err) {
        logger.warn('Failed to time a page response', { err })
      }
      return writeHead.apply(this, args)
    } as typeof writeHead

    res.once('close', () => {
      try {
        const totalMs = now() - startedAt
        if (totalMs < thresholdMs) return
        const finalMatch = match ?? readRouteMatch(req)
        if (!isPageResponse(res, finalMatch)) return
        log('Slow web request', {
          event: 'slow_web_request',
          method: req.method ?? 'GET',
          route: finalMatch?.pathname ?? 'unmatched',
          status: res.headersSent ? res.statusCode : null,
          client_aborted: !res.writableFinished,
          total_ms: Math.round(totalMs),
          first_byte_ms: firstByteMs === undefined ? null : Math.round(firstByteMs),
          request_id: readRequestId(req),
          api_calls: calls.count,
          summed_api_ms: Math.round(calls.summedMs),
          slowest_api_calls: calls.slowest,
        })
      } catch (err) {
        logger.warn('Failed to log a slow web request', { err })
      }
    })
    return calls
  } catch (err) {
    logger.warn('Failed to observe a web request', { err })
    return undefined
  }
}

/** The route Next matched. Its pathname is the registered pattern, such as `/topics/[id]`. */
function readRouteMatch(req: IncomingMessage) {
  return getRequestMeta(req as NextIncomingMessage, 'match')?.definition
}

/** Not a route handler and not an event stream. An unmatched request counts as a page. */
function isPageResponse(res: ServerResponse, match: ReturnType<typeof readRouteMatch>): boolean {
  const kind = String(match?.kind)
  if (kind === 'APP_ROUTE' || kind === 'PAGES_API') return false
  return !String(res.getHeader('content-type')).startsWith('text/event-stream')
}

function appendServerTiming(res: ServerResponse, firstByteMs: number, calls: ApiCallStats): void {
  if (res.headersSent) return
  res.appendHeader(
    'Server-Timing',
    // API calls overlap, so the API figure is a sum and can exceed the page figure.
    `web;dur=${firstByteMs.toFixed(1)}, api;dur=${calls.summedMs.toFixed(1)};desc="${calls.count} calls, summed"`,
  )
}

// The Worker sets a UUID. Anything else is not logged, so a caller cannot put its own text in.
function readRequestId(req: IncomingMessage): string | null {
  const id = req.headers['x-request-id']
  return typeof id === 'string' && REQUEST_ID_PATTERN.test(id) ? id : null
}
