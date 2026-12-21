import type { UnreadCount } from '@/types/api-responses'
import { isUnreadCount } from '@/lib/unread-count'
import { openBroadcastChannel } from '@/lib/broadcast-channel'
import { readOrInitializePushBinding } from '@/lib/push-service-worker'
import { unreadEventName } from './unread-event'

interface UnreadPoll {
  userId: string
  refresh: (signal: AbortSignal) => Promise<void>
  intervalSeconds: () => number
  receive: (observation: UnreadCount) => void
}

async function hasPushBinding() {
  const registration = await navigator.serviceWorker?.getRegistration()
  return (
    registration?.active && (await readOrInitializePushBinding(registration)).status === 'bound'
  )
}

// The signed-in navbar polls in one visible leader tab. Without Web Locks or
// BroadcastChannel, each visible tab polls independently.
export function startUnreadPoll({ userId, refresh, intervalSeconds, receive }: UnreadPoll) {
  const name = unreadEventName(userId)
  const channel = openBroadcastChannel(name)
  let visible: AbortController | undefined
  let leader: AbortSignal | undefined
  let timer: number | undefined
  let busy: AbortSignal | undefined
  let pushEnabled = false
  let pushKnown = false

  function schedule() {
    window.clearTimeout(timer)
    if (!leader || busy) return
    const seconds = Math.max(30, intervalSeconds() || 60)
    timer = window.setTimeout(tick, Math.min(seconds * (pushEnabled ? 5000 : 1000), 2147483647))
  }

  async function tick(current = leader) {
    if (!current || busy === current) return
    window.clearTimeout(timer)
    busy = current
    try {
      await refresh(AbortSignal.any([current, AbortSignal.timeout(10000)]))
    } finally {
      if (busy === current) {
        busy = undefined
        schedule()
      }
    }
  }

  function lead(signal: AbortSignal) {
    if (signal.aborted) return
    leader = signal
    void tick()
    return new Promise<void>(resolve => {
      signal.addEventListener(
        'abort',
        () => {
          leader = undefined
          window.clearTimeout(timer)
          resolve()
        },
        { once: true },
      )
    })
  }

  function visibilityChanged() {
    if (document.visibilityState !== 'visible') {
      visible?.abort()
      visible = undefined
      return
    }
    if (visible) return
    visible = new AbortController()
    const { signal } = visible
    if (!navigator.locks || !channel) {
      void lead(signal)
      return
    }
    // A visible follower asks the incumbent for a fresh count. Queued locks take over on hide.
    publish('refresh')
    void navigator.locks
      .request(name, { signal }, () => lead(signal))
      .catch(() => {
        if (!signal.aborted) void lead(signal)
      })
  }

  function publish(value: { count: number; capped: boolean; observedAtUs: number } | 'refresh') {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- BroadcastChannel is same-origin and accepts only the message.
    channel?.postMessage(value)
  }

  function receiveCount(data: Record<string, unknown>) {
    const observation = {
      unread_count: data.count,
      unread_count_capped: data.capped,
      unread_count_observed_at_us: data.observedAtUs,
    }
    if (isUnreadCount(observation)) receive(observation)
  }

  function onBroadcast({ data }: MessageEvent<'refresh' | Record<string, unknown>>) {
    if (data === 'refresh') void tick()
    else if (data) receiveCount(data)
  }

  function onWorkerMessage({ data }: MessageEvent<Record<string, unknown>>) {
    if (data?.type === 'voucha:push-enabled' && typeof data.enabled === 'boolean') {
      pushKnown = true
      pushEnabled = data.enabled
      schedule()
    }
    if (data?.type === 'voucha:unread' && data.userId === userId) receiveCount(data)
  }

  channel?.addEventListener('message', onBroadcast)
  const { serviceWorker } = navigator
  serviceWorker?.addEventListener('message', onWorkerMessage)
  document.addEventListener('visibilitychange', visibilityChanged)
  visibilityChanged()
  void hasPushBinding()
    .catch(() => false)
    .then(enabled => {
      if (!pushKnown && enabled) {
        pushEnabled = true
        schedule()
      }
    })

  return {
    publish,
    stop() {
      visible?.abort()
      channel?.close()
      serviceWorker?.removeEventListener('message', onWorkerMessage)
      document.removeEventListener('visibilitychange', visibilityChanged)
    },
  }
}
