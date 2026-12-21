'use client'

import { useEffect, useEffectEvent, useState } from 'react'

/** First wait before replacing a stream the browser has permanently closed. */
export const SNAPSHOT_STREAM_REATTACH_BASE_MS = 5_000
export const SNAPSHOT_STREAM_REATTACH_MAX_MS = 60_000

type SnapshotStreamOptions = {
  url: string
  enabled?: boolean
  eventName?: 'snapshot' | 'stats'
  maxReattachments?: number
  onSnapshot: (event: MessageEvent) => void
}

/** Native reconnects handle routine cycles. Replace permanently closed sources with backoff. */
export function useSnapshotStream({
  url,
  onSnapshot,
  enabled = true,
  eventName = 'snapshot',
  maxReattachments = Infinity,
}: SnapshotStreamOptions) {
  const [disconnected, setDisconnected] = useState(false)

  const handleSnapshot = useEffectEvent((event: MessageEvent) => {
    setDisconnected(false)
    onSnapshot(event)
  })
  const handleDisconnect = useEffectEvent(() => setDisconnected(true))

  useEffect(() => {
    if (!enabled) return
    let disposed = false
    let reattachTimer: ReturnType<typeof setTimeout> | undefined
    let reattachFailures = 0
    let current: EventSource

    function scheduleReattach(closed: EventSource) {
      if (reattachTimer !== undefined || current !== closed || reattachFailures >= maxReattachments)
        return
      const delay = Math.min(
        SNAPSHOT_STREAM_REATTACH_BASE_MS * 2 ** reattachFailures,
        SNAPSHOT_STREAM_REATTACH_MAX_MS,
      )
      reattachFailures += 1
      // timer-allow: Back off before reconnecting a closed admin stream.
      reattachTimer = setTimeout(() => {
        reattachTimer = undefined
        closed.close()
        current = open()
      }, delay)
    }

    function open(): EventSource {
      const source = new EventSource(url)
      source.addEventListener(eventName, event => {
        if (disposed || source !== current) return
        reattachFailures = 0
        handleSnapshot(event as MessageEvent)
      })
      source.onerror = () => {
        if (disposed || source !== current) return
        handleDisconnect()
        if (source.readyState === EventSource.CLOSED) scheduleReattach(source)
      }
      return source
    }

    current = open()

    return () => {
      disposed = true
      if (reattachTimer !== undefined) clearTimeout(reattachTimer)
      current.close()
    }
  }, [url, enabled, eventName, maxReattachments])

  return disconnected
}
