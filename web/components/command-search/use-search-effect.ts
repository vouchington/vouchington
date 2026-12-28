'use client'

/**
 * Manages the debounced search effect for CommandSearch.
 *
 * Two paths, chosen per keystroke:
 *   "all" tab → single /api/v1/search request
 *   other tab → one request, chosen by `searchByTab`
 */

import { useEffect, useEffectEvent } from 'react'
import {
  EMPTY_RESULTS,
  searchByTab,
  type SearchResults,
  type SearchTab,
} from '../command-search-data'
import { fetchCombinedSearch } from '@/lib/api/client/search'
import { fetchFediverseSearch } from '@/lib/api/client/fediverse'
import onError from '@/lib/on-error'
import { getNameSearchTooLongMessage } from '@/lib/api/list-search-error'
import { useTranslations } from '@/lib/i18n/use-translations'

export function useSearchEffect(
  query: string,
  activeTab: SearchTab,
  fediverseEnabled: boolean,
  setResults: (results: SearchResults | ((prev: SearchResults) => SearchResults)) => void,
  setLoading: (loading: boolean) => void,
): void {
  const t = useTranslations()
  // The server's message (for example the hashtag limit) reaches the user through onError.
  const reportSearchError = useEffectEvent((err: unknown): string | undefined => {
    const inlineMessage = getNameSearchTooLongMessage(err, t) ?? undefined
    onError(err, {
      fallback: t('extracted.components.commandSearch.searchFailedPleaseTryAgain_46a6a88b'),
      display: inlineMessage ? 'inline' : 'toast',
      tags: { component: 'command-search' },
    })
    return inlineMessage
  })

  useEffect(() => {
    if (!query.trim()) {
      queueMicrotask(() => {
        setResults(EMPTY_RESULTS)
        setLoading(false)
      })
      return undefined
    }

    queueMicrotask(() => setLoading(true))
    const abortController = new AbortController()
    const signal = abortController.signal

    const timer = setTimeout(async () => {
      if (activeTab === 'all') {
        try {
          const nextResults = await fetchCombinedSearch(query, signal)
          if (!signal.aborted) {
            setResults({ ...nextResults, searchKey: `${activeTab}\0${query}` })
            setLoading(false)
          }
        } catch (err) {
          if (!signal.aborted) {
            const errorMessage = reportSearchError(err)
            setResults({
              ...EMPTY_RESULTS,
              searchKey: `${activeTab}\0${query}`,
              failed: true,
              errorMessage,
            })
            setLoading(false)
          }
        }
        // The Fediverse request is independent: a rejected local search (for example
        // too many hashtags) must not suppress it.
        if (fediverseEnabled && !signal.aborted) {
          const fediverse = await fetchFediverseSearch({ q: query, limit: 3, signal }).catch(
            () => ({ buckets: [] }),
          )
          if (!signal.aborted) {
            setResults(prev => ({
              ...prev,
              searchKey: `${activeTab}\0${query}`,
              fediverse: fediverse.buckets.flatMap(bucket => bucket.items),
            }))
          }
        }
      } else {
        try {
          const nextResults = await searchByTab(query, activeTab, signal)
          if (!signal.aborted) {
            setResults({ ...nextResults, searchKey: `${activeTab}\0${query}` })
            setLoading(false)
          }
        } catch (err) {
          if (!signal.aborted) {
            const errorMessage = reportSearchError(err)
            setResults({
              ...EMPTY_RESULTS,
              searchKey: `${activeTab}\0${query}`,
              failed: true,
              errorMessage,
            })
            setLoading(false)
          }
        }
      }
    }, 300)

    return () => {
      clearTimeout(timer)
      abortController.abort()
    }
  }, [query, activeTab, fediverseEnabled, setResults, setLoading])
}
