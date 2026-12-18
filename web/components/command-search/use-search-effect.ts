'use client'

/**
 * Manages the debounced search effect for CommandSearch.
 *
 * Two paths, chosen per keystroke:
 *   "all" tab → single /api/v1/search request
 *   other tab → single per-entity endpoint
 */

import { useEffect } from 'react'
import {
  EMPTY_RESULTS,
  searchByTab,
  type SearchResults,
  type SearchTab,
} from '../command-search-data'
import { fetchCombinedSearch } from '@/lib/api/client/search'
import { fetchFediverseSearch } from '@/lib/api/client/fediverse'
import onError from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'

export function useSearchEffect(
  query: string,
  activeTab: SearchTab,
  fediverseEnabled: boolean,
  setResults: (results: SearchResults | ((prev: SearchResults) => SearchResults)) => void,
  setLoading: (loading: boolean) => void,
): void {
  const t = useTranslations()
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

    // The server's message (for example the hashtag limit) reaches the user through onError.
    const reportSearchError = (err: unknown) =>
      onError(err, {
        fallback: t(
          'extracted.communities.communityListAutocomplete.searchFailedPleaseTryAgain_46a6a88b',
        ),
        tags: { component: 'command-search' },
      })

    // timer-allow: Debounce command searches while typing.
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
            setResults(EMPTY_RESULTS)
            setLoading(false)
            reportSearchError(err)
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
            setResults(EMPTY_RESULTS)
            setLoading(false)
            reportSearchError(err)
          }
        }
      }
    }, 300)

    return () => {
      clearTimeout(timer)
      abortController.abort()
    }
  }, [query, activeTab, fediverseEnabled, setResults, setLoading, t])
}
