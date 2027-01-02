import { AsyncLocalStorage } from 'node:async_hooks'
import { performance } from 'node:perf_hooks'

const LOGGED_API_CALLS = 10

export type ApiCall = { method: string; route: string; ms: number }

/** The API calls one page request has finished. */
export type ApiCallStats = { count: number; summedMs: number; slowest: ApiCall[] }

// Next bundles instrumentation apart from the application, so each bundle holds its own copy of
// this module. A global symbol lets them share one store.
const STORAGE_KEY = Symbol.for('voucha.web.api-call-stats')
const shared = globalThis as { [STORAGE_KEY]?: AsyncLocalStorage<ApiCallStats> }

export const apiCallStorage = shared[STORAGE_KEY] ?? new AsyncLocalStorage<ApiCallStats>()
// oxlint-disable-next-line no-mistakes/no-object-mutation -- only a global is visible to both bundles.
shared[STORAGE_KEY] = apiCallStorage

export function createApiCallStats(): ApiCallStats {
  return { count: 0, summedMs: 0, slowest: [] }
}

/**
 * `fetch` for server-side API calls. Inside a page request it records the call's method, coarse
 * route and time until the response headers arrived.
 */
export const timedApiFetch: typeof fetch = (input, init) => {
  const stats = apiCallStorage.getStore()
  if (!stats) return fetch(input, init)
  const startedAt = performance.now()
  return fetch(input, init).finally(() => {
    recordApiCall(stats, input, init?.method, performance.now() - startedAt)
  })
}

// oxlint-disable no-mistakes/no-object-mutation -- a per-request accumulator: overlapping calls add to the one object the request's store holds.
function recordApiCall(
  stats: ApiCallStats,
  input: Parameters<typeof fetch>[0],
  method: string | undefined,
  ms: number,
): void {
  stats.count += 1
  stats.summedMs += ms
  stats.slowest.push({ method: method ?? 'GET', route: apiRoute(input), ms: Math.round(ms) })
  stats.slowest.sort((a, b) => b.ms - a.ms)
  if (stats.slowest.length > LOGGED_API_CALLS) stats.slowest.pop()
}
// oxlint-enable no-mistakes/no-object-mutation

/**
 * The resource family of an API URL, such as `/api/v1/posts`. The web server has no API route
 * patterns, so this keeps only the segment every API route spells literally. Anything after it can
 * be an id or a slug.
 */
function apiRoute(input: Parameters<typeof fetch>[0]): string {
  try {
    const url = new URL(input instanceof Request ? input.url : input)
    const [, api, version, family] = url.pathname.split('/')
    return api === 'api' && version === 'v1' && family ? `/api/v1/${family}` : 'other'
  } catch {
    return 'other'
  }
}
