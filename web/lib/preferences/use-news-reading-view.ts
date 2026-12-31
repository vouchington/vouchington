'use client'

import { useEffect, useEffectEvent } from 'react'
import { useRouter } from 'next/navigation'
import { INLINE_READING_QUERY, NEWS_READING_VIEW_KEY } from './news-reading-view'
import { getPreference, setPreference } from './storage'
import { subscribePreference } from './cross-tab'

export function useNewsReadingView(inline: boolean | undefined) {
  const { replace } = useRouter()
  function navigate(next: boolean) {
    const url = new URL(window.location.href)
    if ((url.searchParams.get(INLINE_READING_QUERY) === 'inline') === next) return
    if (next) url.searchParams.set(INLINE_READING_QUERY, 'inline')
    else url.searchParams.delete(INLINE_READING_QUERY)
    url.searchParams.delete('after')
    replace(`${url.pathname}${url.search}${url.hash}`, { scroll: false })
  }
  const sync = useEffectEvent((value: string) => navigate(value === 'inline'))
  useEffect(() => {
    if (inline === undefined) return
    if (
      !new URLSearchParams(window.location.search).has(INLINE_READING_QUERY) &&
      getPreference(NEWS_READING_VIEW_KEY) === 'inline'
    )
      sync('inline')
    return subscribePreference(NEWS_READING_VIEW_KEY, sync)
  }, [inline])

  return function selectReadingView(next: boolean) {
    if (inline === undefined) return
    setPreference(NEWS_READING_VIEW_KEY, next ? 'inline' : 'cards')
    navigate(next)
  }
}
