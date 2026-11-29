import { CrawlerNetworkError, CrawlerRateLimitError } from '@modules/on-error/errors'
import { isDnsLookupError } from '@vouchington/http-transport/fetch'
import onError from '@modules/on-error'
import { trackDomainRateLimitLocked } from '@services/analytics'
import { recordHostnameDnsFailure } from '@services/urls-hostnames/dns-failures'
import {
  isHostnameAnsweredError,
  isHostnameUnreachableError,
  recordHostnameNetworkFailure,
  resetHostnameFailures,
} from '@services/urls-hostnames/network-backoff'
import { recordHostnameRateLimitUntil } from '@services/urls-hostnames/rate-limit'
import { resolveFetchOutcomeAction } from '../fetch-outcome.mts'
import { updateCrawl } from '../update.mts'
import { getCrawlErrorState } from '../error-state.mts'
import { getCrawlById } from '../get.mts'
import { safeHostname } from '../crawl-url-utils.mts'
import { normalizeDomainRateLimitMs, setDomainRateLimited } from '../domain-rate-limit.mts'
import type { CrawlHostnameRecord, CrawlUrlDependencies } from './types.mts'

export async function recordCrawlError(params: {
  crawlId: string
  crawlStatusRecorded: boolean
  dependencies?: Partial<CrawlUrlDependencies>
  error: unknown
  hostname: CrawlHostnameRecord
  /** The URL this crawl requested; a failure raised by a redirect hop carries another URL. */
  requestUrl: string
  urlId: string
}) {
  const {
    crawlId,
    crawlStatusRecorded,
    dependencies = {},
    error,
    hostname,
    requestUrl,
    urlId,
  } = params
  const hostnameRateLimitRecorded = await lockRateLimitedHostname(error, hostname)
  trackDnsFailure(error, hostname.id, dependencies.resolveDnsCanary)
  await trackNetworkReachability(error, hostname, requestUrl)

  if (!crawlStatusRecorded) {
    const crawl = await getCrawlById(crawlId, urlId, { readOnly: false })
    if (crawl?.completed_at) return

    await updateCrawl(crawlId, urlId, {
      completed_at: new Date(),
      ...getCrawlErrorState(error),
      preserveFailureStampOnRateLimit: !hostnameRateLimitRecorded,
    })
  }
}

async function lockRateLimitedHostname(
  error: unknown,
  hostname: CrawlHostnameRecord,
): Promise<boolean> {
  if (!(error instanceof CrawlerRateLimitError)) return true

  const errorHostname = safeHostname(error.url)
  if (errorHostname && errorHostname !== hostname.hostname) return false

  const retryAfterMs = error.retryAfterMs ?? undefined
  const action = resolveFetchOutcomeAction({ kind: 'rate_limited' })
  let lockMs = normalizeDomainRateLimitMs(retryAfterMs)
  try {
    lockMs = await setDomainRateLimited(hostname.id, retryAfterMs)
    trackDomainRateLimitLocked('html', hostname.hostname, lockMs)
  } catch (err) {
    /* v8 ignore next 2 -- Valkey remains real in tests; forced client failures would destabilize shared test state. */
    const lockWriteError = err instanceof Error ? err : new Error(String(err))
    onError(lockWriteError)
  }
  if (action.recordHostnameRateLimit) {
    try {
      await recordHostnameRateLimitUntil(hostname.id, lockMs)
      return true
    } catch (err) {
      onError(err instanceof Error ? err : new Error(String(err)))
      return false
    }
  }
  return false
}

function trackDnsFailure(
  error: unknown,
  hostnameId: string,
  resolveCanary: (() => Promise<void>) | undefined,
) {
  if (error instanceof CrawlerNetworkError && isDnsLookupError(error)) {
    // Deliberately not awaited by recordCrawlError: this is a best-effort tracking side effect,
    // not part of the crawl-error recording flow, so it isolates its own errors via `.catch`
    // rather than propagating a promise the (synchronous, fire-and-forget) caller would await.
    // oxlint-disable-next-line promise/no-promise-in-callback
    recordHostnameDnsFailure(hostnameId, resolveCanary).catch(onError)
  }
}

// Awaited so the backoff state is settled before the job retries; failures stay best-effort.
async function trackNetworkReachability(
  error: unknown,
  hostname: CrawlHostnameRecord,
  requestUrl: string,
) {
  try {
    if (isHostnameAnsweredError(error)) {
      await resetHostnameFailures(hostname.id, { crawlerType: 'html', includeDns: false })
      return
    }
    if (!isHostnameUnreachableError(error)) return
    // Only the hop that made the failed request counts it: every enclosing redirect hop rethrows
    // the same error, and those hops received responses.
    if (error.url !== requestUrl) return
    await recordHostnameNetworkFailure(hostname.id, 'html')
  } catch (err) {
    onError(err instanceof Error ? err : new Error(String(err)))
  }
}
