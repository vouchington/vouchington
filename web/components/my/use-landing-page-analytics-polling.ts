'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

/** Waits before each refresh while the worker computes the result; the list bounds the polling. */
export const LANDING_PAGE_ANALYTICS_POLL_DELAYS_MS = [2_000, 4_000, 8_000, 16_000, 30_000, 30_000]

/**
 * Re-renders the server page (which re-reads the analytics endpoint) with growing delays. Mount it
 * only while the result is `pending`: unmounting on `ready` stops the polling, and it gives up
 * after the last delay.
 */
export function useLandingPageAnalyticsPolling(): { gaveUp: boolean } {
  const router = useRouter()
  const [attempt, setAttempt] = useState(0)
  const gaveUp = attempt >= LANDING_PAGE_ANALYTICS_POLL_DELAYS_MS.length

  useEffect(() => {
    if (gaveUp) return undefined
    // timer-allow: Refresh pending analytics for at most six attempts.
    const timer = setTimeout(() => {
      router.refresh()
      setAttempt(current => current + 1)
    }, LANDING_PAGE_ANALYTICS_POLL_DELAYS_MS[attempt])
    return () => clearTimeout(timer)
  }, [gaveUp, attempt, router])

  return { gaveUp }
}
