/**
 * Requests a page may send more than once during one load, keyed by pathname (any query) or by
 * an exact path and query. Each entry names why the repeat is intended (polling) or the issue that
 * tracks removing it. Pagination with a different cursor is a different URL and needs no entry.
 */
const KNOWN_DUPLICATE_API_REQUESTS: Readonly<Record<string, string>> = {
  '/api/v1/captcha-config':
    'useTurnstileAlwaysApprove fetches once per Turnstile form, and post pages render several; #8720.',
}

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
 * once, skipping requests in the allow list.
 */
export function findDuplicateApiRequests(
  requests: readonly RecordedApiRequest[],
  allowed: Readonly<Record<string, string>> = KNOWN_DUPLICATE_API_REQUESTS,
): string[] {
  const counts = new Map<string, number>()
  for (const { method, url } of requests) {
    const pathname = new URL(url, 'http://route-sweep.invalid').pathname
    if (Object.hasOwn(allowed, pathname) || Object.hasOwn(allowed, url)) continue
    const key = `${method} ${url}`
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return [...counts]
    .filter(([, count]) => count > 1)
    .map(([key, count]) => `${key} ×${count}`)
    .toSorted()
}

/**
 * Records one page load's API requests. `arm()` before navigating, call `record()` for every
 * request and `commit()` when the main frame commits a document. Recording starts when the
 * document the armed navigation requested commits: until then the previous document is still
 * alive, and what it sends (a resize that remounts its sidebar, a late effect) is not counted.
 * Each later navigation request (a redirect hop) pauses recording until its own commit and starts
 * the load over. `stop()` once the load is checked, so later interactions are not counted either.
 */
export class PageLoadApiRequests {
  private readonly requests: RecordedApiRequest[] = []
  private armed = false
  private awaitingCommit = false
  private recording = false
  private readonly appOrigin: string

  constructor(appOrigin: string) {
    this.appOrigin = appOrigin
  }

  arm(): void {
    this.requests.length = 0
    this.armed = true
    this.awaitingCommit = false
    this.recording = false
  }

  record(method: string, url: string, isMainFrameNavigation: boolean): void {
    if (isMainFrameNavigation) {
      if (!this.armed) return
      this.awaitingCommit = true
      this.recording = false
      return
    }
    if (this.recording) recordApiRequest(this.requests, this.appOrigin, method, url)
  }

  /** Call when the main frame commits a document; same-document navigations are ignored. */
  commit(): void {
    if (!this.awaitingCommit) return
    this.awaitingCommit = false
    this.requests.length = 0
    this.recording = true
  }

  /**
   * Stops recording and returns the duplicates, as `findDuplicateApiRequests` reports them. Throws
   * when the armed navigation never committed a document, since nothing was counted then.
   */
  stop(): string[] {
    if (this.armed && !this.recording) {
      throw new Error('The armed navigation never committed a document, so no request was counted')
    }
    this.armed = false
    this.awaitingCommit = false
    this.recording = false
    return findDuplicateApiRequests(this.requests)
  }
}
