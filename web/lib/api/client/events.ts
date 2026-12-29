import { ANALYTICS_BATCH_LIMIT, type AnalyticsEvent } from '@ts-shared/utils/analytics-event'
import { hasNavigatorGlobalPrivacyControl } from '@/lib/privacy/global-privacy-control'

// Leave room for other requests sharing the browser's 64 KiB keepalive budget.
const MAX_BODY_BYTES = 32 * 1024
const MAX_PENDING_BYTES = 256 * 1024
const EMPTY_BODY_BYTES = '{"events":[]}'.length
const encoder = new TextEncoder()

class EventQueue {
  private readonly events: { serialized: string; bytes: number }[] = []
  private bytes = 0
  private ready = 0

  needsFlushBefore(bytes: number): boolean {
    return (
      this.events.length >= ANALYTICS_BATCH_LIMIT ||
      EMPTY_BODY_BYTES + this.bytes + this.events.length + bytes > MAX_BODY_BYTES
    )
  }

  enqueue(serialized: string, bytes: number): void {
    // Only serialized event bytes count toward the backlog. Envelopes are built at dispatch.
    if (this.bytes + bytes > MAX_PENDING_BYTES) return
    this.events.push({ serialized, bytes })
    this.bytes += bytes
  }

  requestFlush(): void {
    // Repeated interactions extend the ready prefix without creating separate batches.
    this.ready = this.events.length
  }

  take(budget: number) {
    let eventBytes = 0
    let count = 0
    while (count < this.ready && count < ANALYTICS_BATCH_LIMIT) {
      const next = this.events[count]!.bytes
      if (EMPTY_BODY_BYTES + eventBytes + count + next > budget) break
      eventBytes += next
      count++
    }
    if (!count) return null
    const batch = this.events.splice(0, count)
    this.ready -= count
    this.bytes -= eventBytes
    const bytes = EMPTY_BODY_BYTES + eventBytes + count - 1
    return { body: `{"events":[${batch.map(event => event.serialized).join(',')}]}`, bytes }
  }
}

let pending = new EventQueue()
let inFlightBytes = 0

function flush(): void {
  pending.requestFlush()
  drain(false)
}

// Only a page going into the background can bypass the ordering guarantee.
function drain(hidden: boolean): void {
  if (hasNavigatorGlobalPrivacyControl()) {
    pending = new EventQueue()
    return
  }
  if (!hidden && inFlightBytes) return
  while (inFlightBytes < 64 * 1024) {
    const batch = pending.take(Math.min(MAX_BODY_BYTES, 64 * 1024 - inFlightBytes))
    if (!batch) return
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

function onAuxClick(event: MouseEvent): void {
  if (event.button === 1) flush()
}

function onVisibilityChange(): void {
  if (document.visibilityState !== 'hidden') return
  pending.requestFlush()
  drain(true)
}

export function queueEvent(event: AnalyticsEvent): void {
  if (hasNavigatorGlobalPrivacyControl()) return
  const serialized = JSON.stringify(event)
  const bytes = encoder.encode(serialized).byteLength
  if (EMPTY_BODY_BYTES + bytes > MAX_BODY_BYTES) return
  if (pending.needsFlushBefore(bytes)) flush()
  pending.enqueue(serialized, bytes)
  // Bubble after the page's click handler so its event joins the same batch.
  document.addEventListener('click', flush)
  document.addEventListener('auxclick', onAuxClick)
  // ast-grep-ignore: web-page-wide-keydown-uses-shared-check -- not a shortcut: sends queued events before the page changes
  document.addEventListener('keydown', flush)
  document.addEventListener('visibilitychange', onVisibilityChange)
}
