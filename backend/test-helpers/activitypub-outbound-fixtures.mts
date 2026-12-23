import dns from 'node:dns'
import net from 'node:net'
import { onTestFinished, vi } from 'vitest'
import * as http from '@modules/utils/http'
import { verifySignature } from '@modules/http-signatures'

export type CapturedActivityPubRequest = {
  url: string
  body: string
  headers: Record<string, string>
}

/**
 * Replaces only the network under the real `deliverActivityToInbox`: DNS answers a public address
 * for non-IP hostnames and the POST is recorded instead of sent. The SSRF guard, signing, error
 * classification and Retry-After parsing still run in production code. Restored when the test ends.
 */
export function stubActivityPubSocketForTest(
  respond: (url: string) => Response = () => new Response(null, { status: 202 }),
): CapturedActivityPubRequest[] {
  const captured: CapturedActivityPubRequest[] = []
  stubPublicDnsForTest()
  const originalFetchWithTimeout = http.fetchWithTimeout
  const fetchSpy = vi.spyOn(http, 'fetchWithTimeout').mockImplementation(async options => {
    if (options.method !== 'POST') return originalFetchWithTimeout(options)
    captured.push({
      url: options.url,
      body: options.body as string,
      headers: options.headers,
    })
    return {
      response: respond(options.url),
      responseSignal: new AbortController().signal,
    }
  })
  onTestFinished(() => fetchSpy.mockRestore())
  return captured
}

/** Resolves every non-IP hostname to a public address; real IP literals skip DNS in the guard. */
export function stubPublicDnsForTest(): void {
  const lookup = dns.promises.lookup as (hostname: string, options?: unknown) => Promise<unknown>
  const spy = vi.spyOn(dns.promises, 'lookup').mockImplementation((async (
    hostname: string,
    options?: unknown,
  ) => {
    if (net.isIP(hostname)) return lookup.call(dns.promises, hostname, options)
    return [{ address: '93.184.216.34', family: 4 }]
  }) as never)
  onTestFinished(() => spy.mockRestore())
}

/** Whether a captured request carries a valid HTTP Signature for `publicKeyPem`. */
export function isCapturedActivityPubRequestSigned(
  request: CapturedActivityPubRequest,
  publicKeyPem: string,
): boolean {
  const url = new URL(request.url)
  return verifySignature(
    'POST',
    url.pathname + url.search,
    url.host,
    request.body,
    request.headers.signature!,
    request.headers.digest!,
    request.headers.date!,
    publicKeyPem,
  ).valid
}
