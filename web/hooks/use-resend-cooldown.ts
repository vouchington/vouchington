'use client'

import { useCallback, useState } from 'react'
import { getRetryAfterSeconds } from '@vouchington/api-client'
import { useCountdown } from './use-countdown'

/** Seconds the server asks clients to wait before another email code, or 0 when absent. */
export function readResendAfterSeconds(response: unknown): number {
  if (typeof response !== 'object' || response === null) return 0
  const value = 'resend_after_seconds' in response ? response.resend_after_seconds : undefined
  return typeof value === 'number' && value > 0 ? Math.ceil(value) : 0
}

/**
 * Counts down the server-provided wait before an email code can be requested again. The server
 * enforces the interval; this only keeps the resend control disabled until it ends.
 */
export function useResendCooldown() {
  const [deadline, setDeadline] = useState<number | null>(null)
  const secondsLeft = useCountdown(deadline) ?? 0

  const startFromResponse = useCallback((response: unknown) => {
    const seconds = readResendAfterSeconds(response)
    setDeadline(seconds > 0 ? Date.now() + seconds * 1000 : null)
  }, [])
  const startFromError = useCallback((error: unknown) => {
    const seconds = getRetryAfterSeconds(error)
    if (seconds > 0) setDeadline(Date.now() + seconds * 1000)
  }, [])

  const reset = useCallback(() => setDeadline(null), [])

  return { secondsLeft, reset, startFromError, startFromResponse }
}
