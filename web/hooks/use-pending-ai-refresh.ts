'use client'

import { useEffect, useMemo, useRef, useState } from 'react'

const MAX_PENDING_REFRESH_MS = 60_000

/** Refresh a visible queue while a saved AI result is still pending. */
export function usePendingAiRefresh(
  pending: boolean,
  refresh: () => void | Promise<void>,
  pendingKey: string | null = null,
  onTimeout?: (expiredKeys: readonly string[]) => void,
): boolean {
  const latestRefresh = useRef(refresh)
  const latestTimeout = useRef(onTimeout)
  const deadlines = useRef(new Map<string, number>())
  const expired = useRef(new Set<string>())
  const finalRefreshRequested = useRef(new Set<string>())
  const [expiredVisible, setExpiredVisible] = useState<ReadonlySet<string>>(() => new Set())
  const pendingKeys = useMemo(
    () => (pending ? (pendingKey ? pendingKey.split('|') : ['pending']) : []),
    [pending, pendingKey],
  )
  useEffect(() => {
    latestRefresh.current = refresh
    latestTimeout.current = onTimeout
  }, [refresh, onTimeout])
  useEffect(() => {
    const visible = new Set(pendingKeys)
    let cancelled = false
    for (const key of deadlines.current.keys()) {
      if (!visible.has(key)) deadlines.current.delete(key)
    }
    for (const key of expired.current) {
      if (!visible.has(key)) expired.current.delete(key)
    }
    for (const key of finalRefreshRequested.current) {
      if (!visible.has(key)) finalRefreshRequested.current.delete(key)
    }
    queueMicrotask(() => {
      if (cancelled) return
      setExpiredVisible(current => {
        const next = new Set([...current].filter(key => visible.has(key)))
        return next.size === current.size ? current : next
      })
    })
    for (const key of pendingKeys) {
      if (!deadlines.current.has(key))
        deadlines.current.set(key, Date.now() + MAX_PENDING_REFRESH_MS)
    }
    if (pendingKeys.length === 0)
      return () => {
        cancelled = true
      }
    const flight = { inFlight: false }
    // timer-allow: Refresh visible pending AI results until each 60-second deadline, including one final read.
    const interval = window.setInterval(() => {
      const now = Date.now()
      const newlyExpired = pendingKeys.filter(
        key => now >= deadlines.current.get(key)! && !expired.current.has(key),
      )
      if (flight.inFlight) return
      const needsFinalRefresh = newlyExpired.some(key => !finalRefreshRequested.current.has(key))
      if (needsFinalRefresh) {
        for (const key of newlyExpired) finalRefreshRequested.current.add(key)
      } else if (newlyExpired.length > 0) {
        for (const key of newlyExpired) expired.current.add(key)
        setExpiredVisible(new Set(expired.current))
        latestTimeout.current?.(newlyExpired)
      }
      if (!needsFinalRefresh && pendingKeys.every(key => now >= deadlines.current.get(key)!)) {
        window.clearInterval(interval)
        return
      }
      flight.inFlight = true
      void Promise.resolve()
        .then(() => (cancelled ? undefined : latestRefresh.current()))
        .catch((err: unknown) => {
          console.error('Could not refresh pending AI result', err)
        })
        .finally(() => {
          flight.inFlight = false
        })
    }, 5000)
    return () => {
      cancelled = true
      window.clearInterval(interval)
    }
  }, [pendingKeys])
  return pendingKeys.some(key => expiredVisible.has(key))
}
