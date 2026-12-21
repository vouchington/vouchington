'use client'

import { useSyncExternalStore } from 'react'
import { watchVisibleClock } from './visible-clock'

const subscribers = new Set<() => void>()
let stopClock: (() => void) | undefined
let currentNow = Date.now()

function tick(now: number) {
  currentNow = now
  for (const notify of subscribers) notify()
  return 60_000 - (now % 60_000)
}

function getSnapshot() {
  return currentNow
}

function getServerSnapshot() {
  return null
}

function subscribe(notify: () => void): () => void {
  subscribers.add(notify)
  stopClock ??= watchVisibleClock(tick)
  return () => {
    subscribers.delete(notify)
    if (subscribers.size === 0) {
      stopClock?.()
      stopClock = undefined
    }
  }
}

/** All relative timestamps share one minute clock after hydration. */
export function useNow(): number | null {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
