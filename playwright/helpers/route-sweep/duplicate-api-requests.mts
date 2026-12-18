/**
 * Endpoints a page may request more than once during one load, keyed by pathname. Each entry
 * names why the repeat is intended (polling, pagination) or the issue that tracks removing it.
 * Pagination with a different cursor is a different URL and needs no entry.
 */
export const KNOWN_DUPLICATE_API_REQUESTS: Readonly<Record<string, string>> = {}

export interface RecordedApiRequest {
  method: string
  url: string
}

/** Records a request when it is a same-origin `/api/` call; returns whether it was recorded. */
export function recordApiRequest(
  buffer: RecordedApiRequest[],
  pageOrigin: string,
  method: string,
  url: string,
): boolean {
  const parsed = new URL(url)
  if (parsed.origin !== pageOrigin || !parsed.pathname.startsWith('/api/')) return false
  buffer.push({ method, url: `${parsed.pathname}${parsed.search}` })
  return true
}

/**
 * Returns `METHOD /path?query ×N` for each method and URL (query included) requested more than
 * once, skipping endpoints in the allow list.
 */
export function findDuplicateApiRequests(
  requests: readonly RecordedApiRequest[],
  allowed: Readonly<Record<string, string>> = KNOWN_DUPLICATE_API_REQUESTS,
): string[] {
  const counts = new Map<string, number>()
  for (const { method, url } of requests) {
    const pathname = new URL(url, 'http://route-sweep.invalid').pathname
    if (Object.hasOwn(allowed, pathname)) continue
    const key = `${method} ${url}`
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return [...counts]
    .filter(([, count]) => count > 1)
    .map(([key, count]) => `${key} ×${count}`)
    .toSorted()
}

/**
 * Records one page load's API requests: `start()` before navigating, `stop()` once the load is
 * checked, so later interactions (a resize that remounts, a click) are not counted.
 */
export class PageLoadApiRequests {
  private readonly requests: RecordedApiRequest[] = []
  private recording = false
  private readonly appOrigin: string

  constructor(appOrigin: string) {
    this.appOrigin = appOrigin
  }

  start(): void {
    this.requests.length = 0
    this.recording = true
  }

  record(method: string, url: string): void {
    if (this.recording) recordApiRequest(this.requests, this.appOrigin, method, url)
  }

  /** Stops recording and returns the duplicates, as `findDuplicateApiRequests` reports them. */
  stop(): string[] {
    this.recording = false
    return findDuplicateApiRequests(this.requests)
  }
}
