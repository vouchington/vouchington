import {
  DEFAULT_DNS_TIMEOUT_MS,
  UnsafeUrlError,
  validateUrl,
  type ResolvedSafeAddress,
} from 'ssrf-guard/node'
import {
  CrawlerNetworkError,
  CrawlerSsrfError,
  CrawlerTimeoutError,
} from '@modules/on-error/errors'
import { isTimeoutError } from '@vouchington/http-transport/fetch'

type ResolveSafeCrawlerAddressesDependencies = {
  validateUrl: typeof validateUrl
}

const defaultDependencies: ResolveSafeCrawlerAddressesDependencies = {
  validateUrl,
}

export interface ResolveSafeCrawlerAddressesOptions {
  /** DNS/SSRF resolution timeout in milliseconds. Default: ssrf-guard's DEFAULT_DNS_TIMEOUT_MS. */
  timeoutMs?: number
  dependencies?: Partial<ResolveSafeCrawlerAddressesDependencies>
}

/** Resolves and SSRF-validates a URL's addresses under a bounded DNS-resolution timeout. */
export async function resolveSafeCrawlerAddresses(
  url: string,
  options?: ResolveSafeCrawlerAddressesOptions,
): Promise<ResolvedSafeAddress[]> {
  const dependencies = { ...defaultDependencies, ...options?.dependencies }
  const timeoutMs = options?.timeoutMs ?? DEFAULT_DNS_TIMEOUT_MS
  const startedAt = Date.now()
  try {
    return await dependencies.validateUrl(url, { timeoutMs })
  } catch (err) {
    const duration = Date.now() - startedAt
    if (err instanceof UnsafeUrlError) {
      throw new CrawlerSsrfError(url, err.reason)
    }
    // ssrf-guard rejects a DNS timeout with an Error named `AbortError` whose message is "DNS
    // lookup for … timed out after Nms" — it contains no ENOTFOUND/getaddrinfo/DNS_NULL_ROUTE
    // substring, so the generic CrawlerNetworkError fallback below would misrecord it as
    // network_error: null instead of 'timeout'. Must be checked before that fallback.
    if (isTimeoutError(err)) {
      throw new CrawlerTimeoutError(url, timeoutMs, duration, err)
    }
    throw new CrawlerNetworkError(
      url,
      duration,
      err instanceof Error ? err : new Error(String(err)),
    )
  }
}
