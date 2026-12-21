import { ANALYTICS_BATCH_LIMIT, type AnalyticsEvent } from '@ts-shared/utils/analytics-event'
import { hasNavigatorGlobalPrivacyControl } from '@/lib/privacy/global-privacy-control'

// Leave room for other requests sharing the browser's 64 KiB keepalive budget.
const MAX_BODY_BYTES = 32 * 1024
const MAX_WAITING_BATCHES = 8
const EMPTY_BODY_BYTES = '{"events":[]}'.length
const encoder = new TextEncoder()
let ready: readonly { body: string; bytes: number }[] = []
let inFlightBytes = 0
let pending = ''
let count = 0
let bodyBytes = EMPTY_BODY_BYTES

function finishBatch(): void {
  if (!count) return
  const body = `{"events":[${pending}]}`
  ready = [...ready, { body, bytes: bodyBytes }]
  pending = ''
  count = 0
  bodyBytes = EMPTY_BODY_BYTES
}

function flush(): void {
  finishBatch()
  drain(false)
}

// Only a page going into the background can bypass the ordering guarantee.
function drain(hidden: boolean): void {
  if (hasNavigatorGlobalPrivacyControl()) {
    ready = []
    return
  }
  if (!hidden && inFlightBytes) return
  while (ready.length) {
    const batch = ready[0]!
    if (inFlightBytes + batch.bytes > 64 * 1024) return
    ready = ready.slice(1)
    inFlightBytes += batch.bytes
    void sendBatch(batch.body, batch.bytes)
    if (!hidden) return
  }
}

async function sendBatch(body: string, bytes: number): Promise<void> {
  try {
    await fetch('/api/v1/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
      signal: AbortSignal.timeout(10_000),
    })
  } catch {
    // Delivery is best effort. Retrying could duplicate a batch during navigation.
  } finally {
    inFlightBytes -= bytes
    drain(false)
  }
}

function onVisibilityChange(): void {
  if (document.visibilityState !== 'hidden') return
  finishBatch()
  drain(true)
}

export function queueEvent(event: AnalyticsEvent): void {
  if (hasNavigatorGlobalPrivacyControl()) return
  const serialized = JSON.stringify(event)
  const bytes = encoder.encode(serialized).byteLength
  if (EMPTY_BODY_BYTES + bytes > MAX_BODY_BYTES) return
  if (count >= ANALYTICS_BATCH_LIMIT || bodyBytes + bytes + 1 > MAX_BODY_BYTES) flush()

  // Reserve one slot for the partial batch. Drop new events while all slots are full.
  if (ready.length >= MAX_WAITING_BATCHES) return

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
