'use client'

import { useEffect, useEffectEvent, useReducer } from 'react'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error'

export interface SimilarEntitiesResult<T> {
  data: T | null
  isLoading: boolean
}

interface UseSimilarEntitiesOptions<T> {
  query: string
  minLength?: number
  debounceMs?: number
  fetcher: (q: string, signal: AbortSignal) => Promise<T>
  enabled?: boolean
}

/**
 * Debounced, abortable hook for fetching similarity-ranked entities.
 * Shared by topic recommendations and admin duplicate checks.
 * Effect events read the latest fetcher and translation without restarting the debounce.
 *
 * Errors are routed through @/lib/on-error (search-form rule: no success toast).
 */
export function useSimilarEntities<T>({
  query,
  minLength = 3,
  debounceMs = 400,
  fetcher,
  enabled = true,
}: UseSimilarEntitiesOptions<T>): SimilarEntitiesResult<T> {
  const [result, setResult] = useReducer(
    (
      _: {
        query: string
        data: T | null
        isLoading: boolean
      },
      next: { query: string; data: T | null; isLoading: boolean },
    ) => next,
    {
      query: '',
      data: null,
      isLoading: false,
    },
  )
  const translate = useTranslations()
  const t = useEffectEvent(translate)
  const runFetcher = useEffectEvent(fetcher)
  const trimmed = query.trim()
  const canFetch = enabled && trimmed.length >= minLength

  useEffect(() => {
    if (!canFetch) return undefined
    const controller = new AbortController()

    const timeoutId = setTimeout(() => {
      setResult({ query: trimmed, data: null, isLoading: true })
      runFetcher(trimmed, controller.signal)
        .then(data => {
          if (!controller.signal.aborted) {
            setResult({ query: trimmed, data, isLoading: false })
          }
        })
        .catch((err: unknown) => {
          if (!controller.signal.aborted) {
            setResult({ query: trimmed, data: null, isLoading: false })
            onError(err, {
              fallback: t('extracted.actions.similarItemsFailed_9e3cb058'),
              skipSentry: true,
            })
          }
        })
    }, debounceMs)

    return () => {
      clearTimeout(timeoutId)
      controller.abort()
    }
  }, [trimmed, canFetch, debounceMs])

  return {
    data: canFetch && result.query === trimmed ? result.data : null,
    isLoading: canFetch && (result.query !== trimmed || result.isLoading),
  }
}
