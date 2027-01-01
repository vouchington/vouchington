import { validateUrl } from 'ssrf-guard/node'
import { getSiteUrl } from '@modules/utils'
import { cancelResponseBody, fetchWithTimeout, handleHttpErrors } from '@modules/utils/http'
import { CRAWLER_USER_AGENT } from '@voucha/config'
import createHttpError from 'http-errors'
import { getWebsubNumber, isWebsubEnabled } from './config.mts'
import {
  claimWebsubSubscriptionRequest,
  recordWebsubRequestFailure,
  type WebsubSubscriptionRequest,
} from './subscriptions.mts'

const REQUEST_TIMEOUT_MS = 10_000

export type WebsubRequestOutcome = 'requested' | 'failed' | 'skipped'

/**
 * Sends one due subscription or renewal request. A hub failure is recorded, not thrown: the claim
 * already scheduled the next attempt, and polling continues meanwhile.
 */
export async function requestWebsubSubscription(id: string): Promise<WebsubRequestOutcome> {
  if (!isWebsubEnabled()) return 'skipped'
  const subscription = await claimWebsubSubscriptionRequest(id)
  if (!subscription) return 'skipped'
  try {
    await postSubscriptionRequest(subscription)
    return 'requested'
  } catch (err) {
    await recordWebsubRequestFailure(id, err instanceof Error ? err.message : String(err))
    return 'failed'
  }
}

// The connection is pinned to the validated addresses, and fetchWithTimeout never follows redirects.
/* no-mistakes: integration=http */
async function postSubscriptionRequest(subscription: WebsubSubscriptionRequest): Promise<void> {
  const resolvedAddresses = await validateUrl(subscription.hubUrl)
  const { response } = await fetchWithTimeout({
    url: subscription.hubUrl,
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': CRAWLER_USER_AGENT,
    },
    body: new URLSearchParams({
      'hub.mode': 'subscribe',
      'hub.topic': subscription.topicUrl,
      'hub.callback': getSiteUrl(`/api/v1/websub/subscriptions/${subscription.id}`),
      'hub.secret': subscription.secret,
      'hub.lease_seconds': String(getWebsubNumber('lease_seconds')),
    }).toString(),
    requestTimeoutMs: REQUEST_TIMEOUT_MS,
    responseTimeoutMs: REQUEST_TIMEOUT_MS,
    resolvedAddresses,
  })
  handleHttpErrors({ response, url: subscription.hubUrl })
  cancelResponseBody(response)
  if (!response.ok) {
    throw createHttpError(response.status, `Hub answered with status ${response.status}`)
  }
}
