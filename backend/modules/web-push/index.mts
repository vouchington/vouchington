import { validateUrl } from 'ssrf-guard/node'
import * as webpush from 'web-push'
import { cancelResponseBody, fetchWithTimeout } from '@modules/utils/http'

class WebPushResponseError extends Error {
  readonly statusCode: number

  // The message leaves out the endpoint: its path is the capability to push to the device.
  constructor(statusCode: number) {
    super(`Web push endpoint responded with status ${statusCode}`)
    this.name = 'WebPushResponseError'
    this.statusCode = statusCode
  }
}

/**
 * The only way Web Push leaves the process. A push endpoint is a URL a user registered, so
 * web-push only builds the request (encryption and VAPID headers) and the guarded transport sends
 * it: the host is resolved and validated, the connection is pinned to those addresses, redirects
 * are not followed, the response body is discarded unread, and one deadline covers the whole call.
 *
 * Rejects with ssrf-guard's `UnsafeUrlError` for a blocked endpoint (an error with code
 * `DNS_NULL_ROUTE` when the host resolves only to 0.0.0.0 or ::), and with
 * `WebPushResponseError` for any response outside 2xx.
 */
/* no-mistakes: integration=web-push */
export async function sendWebPushNotification(
  subscription: webpush.PushSubscription,
  payload: string,
  options: { deadlineMs: number; signal: AbortSignal },
): Promise<{ statusCode: number }> {
  const request = webpush.generateRequestDetails(subscription, payload)
  const signal = AbortSignal.any([AbortSignal.timeout(options.deadlineMs), options.signal])
  const resolvedAddresses = await validateUrl(request.endpoint, {
    allowedProtocols: ['https:'],
    signal,
  })
  // The transport sets Content-Length from the body itself.
  const { 'Content-Length': _contentLength, ...headers } = request.headers
  const { response } = await fetchWithTimeout({
    url: request.endpoint,
    method: request.method,
    headers,
    body: new Uint8Array(request.body),
    requestTimeoutMs: options.deadlineMs,
    responseTimeoutMs: options.deadlineMs,
    resolvedAddresses,
    signal,
  })
  cancelResponseBody(response)
  if (!response.ok) {
    throw new WebPushResponseError(response.status)
  }
  return { statusCode: response.status }
}
