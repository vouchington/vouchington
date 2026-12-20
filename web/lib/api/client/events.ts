import { ANALYTICS_BATCH_LIMIT, type AnalyticsEvent } from '@ts-shared/utils/analytics-event'
import { hasNavigatorGlobalPrivacyControl } from '@/lib/privacy/global-privacy-control'

// Leave room for other requests sharing the browser's 64 KiB keepalive budget.
const MAX_BODY_BYTES = 32 * 1024
const EMPTY_BODY_BYTES = '{"events":[]}'.length
const encoder = new TextEncoder()
let pending = ''
let count = 0
let bodyBytes = EMPTY_BODY_BYTES

function ignoreDeliveryFailure(): void {
  // Analytics must never interrupt the reader or retry during navigation.
}

function flush(): void {
  if (!count) return
  const body = `{"events":[${pending}]}`
  pending = ''
  count = 0
  bodyBytes = EMPTY_BODY_BYTES
  if (hasNavigatorGlobalPrivacyControl()) return

  // Delivery is best effort, including during navigation and while offline.
  void fetch('/api/v1/events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: true,
  }).catch(ignoreDeliveryFailure)
}

function onVisibilityChange(): void {
  if (document.visibilityState === 'hidden') flush()
}

export function queueEvent(event: AnalyticsEvent): void {
  if (hasNavigatorGlobalPrivacyControl()) return
  const serialized = JSON.stringify(event)
  const bytes = encoder.encode(serialized).byteLength
  if (EMPTY_BODY_BYTES + bytes > MAX_BODY_BYTES) return
  if (count >= ANALYTICS_BATCH_LIMIT || bodyBytes + bytes + 1 > MAX_BODY_BYTES) flush()

  if (!count) {
    // Bubble after the page's click handler so its event joins the same batch.
    document.addEventListener('click', flush)
    document.addEventListener('keydown', flush)
    document.addEventListener('visibilitychange', onVisibilityChange)
  }
  bodyBytes += bytes + (count ? 1 : 0)
  pending += count ? `,${serialized}` : serialized
  count++
}
