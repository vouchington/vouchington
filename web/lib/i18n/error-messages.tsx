'use client'

import { useEffect } from 'react'
import { setErrorTranslator } from '@/lib/api/error-translator'
import { useTranslations } from './use-translations'

/** Gives the shared error handlers the page's language. */
export function ErrorMessages() {
  const t = useTranslations()
  useEffect(() => {
    setErrorTranslator(t)
    return () => setErrorTranslator(null)
  }, [t])
  return null
}
