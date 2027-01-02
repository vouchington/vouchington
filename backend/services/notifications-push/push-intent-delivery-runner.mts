import { sendWebPushNotification } from '@modules/web-push'
import pMap from 'p-map'
import { DNS_NULL_ROUTE_CODE } from 'ssrf-guard'
import { UnsafeUrlError } from 'ssrf-guard/node'
import type { NotificationPushDeliveryPolicy } from './push-intent-delivery-policy.mts'
import { createNotificationPushIntentLeaseKeeper } from './push-intent-lease-keeper.mts'
import {
  persistClaimedNotificationPushOutcome,
  type NotificationPushEndpointOutcome,
  type PushSubscriptionRow,
} from './push-intent-results.mts'
import { renewNotificationPushIntentLease, type NotificationPushIntent } from './push-intents.mts'
import { buildNotificationPushPayload, type PushPayloadNotification } from './push-payload.mts'
import { logger } from '@ts-shared/utils/logger'

export type PushDeliveryRun = {
  outcomes: NotificationPushEndpointOutcome[]
  subscriptionStale: boolean
  ownershipLost: boolean
  fatalError: Error | undefined
}

export async function runNotificationPushDelivery(input: {
  intent: NotificationPushIntent
  pending: PushSubscriptionRow[]
  notification: PushPayloadNotification
  policy: NotificationPushDeliveryPolicy
}): Promise<PushDeliveryRun> {
  const abort = new AbortController()
  let subscriptionStale = false
  const keeper = createNotificationPushIntentLeaseKeeper({
    intent: input.intent,
    leaseSeconds: input.policy.leaseSeconds,
    renewalMs: input.policy.renewalMs,
    renew: renewNotificationPushIntentLease,
    onLost: () => abort.abort(),
  })
  try {
    await keeper.renewNow()
    if (keeper.ownershipLost) {
      await keeper.stopAndSettle()
      return {
        outcomes: [],
        subscriptionStale,
        ownershipLost: true,
        fatalError: keeper.fatalError,
      }
    }
    keeper.start()
    const results = await pMap(
      input.pending,
      async (subscription): Promise<NotificationPushEndpointOutcome | undefined> => {
        if (keeper.ownershipLost) return undefined
        const outcome = await sendSubscription(
          subscription,
          buildNotificationPushPayload(input.notification, subscription),
          abort.signal,
          input.policy,
        )
        if (!keeper.ownershipLost) {
          try {
            const persistence = await persistClaimedNotificationPushOutcome(input.intent, outcome)
            if (persistence === 'lease_lost') {
              keeper.fail()
              return undefined
            }
            if (persistence === 'subscription_stale') {
              subscriptionStale = true
              return undefined
            }
            if (persistence === 'persisted') return outcome
          } catch (err) {
            keeper.fail(err instanceof Error ? err : new Error('Push outcome persistence failed'))
          }
        }
        return undefined
      },
      { concurrency: input.policy.endpointConcurrency, stopOnError: false },
    )
    await keeper.stopAndSettle()
    if (!keeper.ownershipLost) await keeper.renewNow()
    await keeper.stopAndSettle()
    return {
      outcomes: results.filter(outcome => outcome !== undefined),
      subscriptionStale,
      ownershipLost: keeper.ownershipLost,
      fatalError: keeper.fatalError,
    }
  } finally {
    abort.abort()
  }
}

async function sendSubscription(
  subscription: PushSubscriptionRow,
  payload: string,
  signal: AbortSignal,
  policy: NotificationPushDeliveryPolicy,
): Promise<NotificationPushEndpointOutcome> {
  try {
    await sendWebPushNotification(
      {
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      },
      payload,
      { deadlineMs: policy.requestDeadlineMs, signal },
    )
    return { kind: 'delivered', subscription }
  } catch (err) {
    if (isBlockedEndpointError(err)) {
      // The id and code only: the endpoint is a capability URL, and the message repeats it.
      logger.warn('Blocked push notification delivery', {
        event: 'notification_push_delivery_blocked',
        subscription_id: subscription.id,
        code: (err as { code?: string }).code,
      })
    }
    return { kind: getFailureKind(err), subscription }
  }
}

function getFailureKind(
  error: unknown,
): Exclude<NotificationPushEndpointOutcome['kind'], 'delivered'> {
  // A blocked address: retrying this notification cannot help, but DNS can change, so the
  // subscription stays and the next notification checks it again.
  if (isBlockedEndpointError(error)) return 'notification_terminal_failure'
  const statusCode =
    typeof error === 'object' && error && 'statusCode' in error
      ? (error as { statusCode?: unknown }).statusCode
      : undefined
  if (typeof statusCode !== 'number' || !Number.isInteger(statusCode)) return 'retryable_failure'
  if (statusCode === 404 || statusCode === 410) return 'subscription_invalid'
  if (statusCode === 408 || statusCode === 429 || (statusCode >= 500 && statusCode <= 599)) {
    return 'retryable_failure'
  }
  return statusCode >= 300 && statusCode <= 499
    ? 'notification_terminal_failure'
    : 'retryable_failure'
}

function isBlockedEndpointError(error: unknown): boolean {
  if (error instanceof UnsafeUrlError) return true
  // ssrf-guard reports a host that resolves only to 0.0.0.0 or :: with this code instead.
  return (
    typeof error === 'object' && !!error && 'code' in error && error.code === DNS_NULL_ROUTE_CODE
  )
}
