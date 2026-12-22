'use client'

import { useEffect } from 'react'
import { setRateLimitTranslator } from '@/lib/api/rate-limit-error'
import { useTranslations } from './use-translations'

/** Gives the shared error handlers the page's language for rate limit messages. */
export function RateLimitMessages() {
  const t = useTranslations()
  useEffect(() => {
    setRateLimitTranslator(t)
    return () => setRateLimitTranslator(null)
  }, [t])
  return null
}
