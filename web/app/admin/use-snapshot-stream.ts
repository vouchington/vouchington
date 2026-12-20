'use client'

import { useEffect, useEffectEvent, useState } from 'react'

/** First wait before replacing a stream the browser has permanently closed. */
export const SNAPSHOT_STREAM_REATTACH_BASE_MS = 5_000
export const SNAPSHOT_STREAM_REATTACH_MAX_MS = 60_000

type SnapshotStreamOptions = {
  url: string
  onSnapshot: (event: MessageEvent) => void
}

/** Native reconnects handle routine cycles. Replace permanently closed sources with backoff. */
export function useSnapshotStream({ url, onSnapshot }: SnapshotStreamOptions) {
  const [disconnected, setDisconnected] = useState(false)

  const handleSnapshot = useEffectEvent((event: MessageEvent) => {
    setDisconnected(false)
    onSnapshot(event)
  })
  const handleDisconnect = useEffectEvent(() => setDisconnected(true))

  useEffect(() => {
    let reattachTimer: ReturnType<typeof setTimeout> | undefined
    let reattachFailures = 0
    let current: EventSource

    function scheduleReattach(closed: EventSource) {
      if (reattachTimer !== undefined || current !== closed) return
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
      source.addEventListener('snapshot', event => {
        reattachFailures = 0
        handleSnapshot(event as MessageEvent)
      })
      source.onerror = () => {
        handleDisconnect()
        if (source.readyState === EventSource.CLOSED) scheduleReattach(source)
      }
      return source
    }

    current = open()

    return () => {
      if (reattachTimer !== undefined) clearTimeout(reattachTimer)
      current.close()
    }
  }, [url])

  return disconnected
}
