'use client'

import { useCallback, useSyncExternalStore } from 'react'
import { watchVisibleClock } from './visible-clock'

export function useCountdown(deadline: number | null) {
  const subscribe = useCallback(
    (notify: () => void) => {
      if (deadline === null) return () => {}
      return watchVisibleClock(now => {
        notify()
        const remaining = deadline - now
        return remaining > 0 ? remaining % 1000 || 1000 : null
      })
    },
    [deadline],
  )
  return useSyncExternalStore(
    subscribe,
    () => (deadline === null ? null : Math.max(0, Math.ceil((deadline - Date.now()) / 1000))),
    () => null,
  )
}
