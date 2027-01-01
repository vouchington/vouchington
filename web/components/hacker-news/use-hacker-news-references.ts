'use client'

import { useEffect, useRef, useState } from 'react'
import { fetchRssFeedItem } from '@/lib/api/client/rss-feed-items'
import onError from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { HackerNewsReferenceDetail } from '@/types/hacker-news'

/** The stories and comments of an item, loaded on demand. Calling `load` again retries a failure. */
export function useHackerNewsReferences(
  itemId: string,
  initial: HackerNewsReferenceDetail | undefined,
) {
  const t = useTranslations()
  const [loaded, setLoaded] = useState<HackerNewsReferenceDetail>()
  const [error, setError] = useState<string>()
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const references = initial ?? loaded

  async function load() {
    if (references || request.current) return
    const controller = new AbortController()
    request.current = controller
    setError(undefined)
    try {
      const response = await fetchRssFeedItem(
        itemId,
        AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
      )
      setLoaded(
        response.rss_feed_item_hacker_news_references?.[itemId] ?? {
          story_count: 0,
          comment_count: 0,
          stories: [],
          comments: [],
        },
      )
    } catch (err) {
      if (controller.signal.aborted) return
      setError(
        onError(err, {
          display: 'inline',
          useServerMessage: false,
          fallback: t('extracted.api.errorHelpers.anErrorOccurredPleaseTryAgain_9c170dda'),
        }),
      )
    } finally {
      request.current = null
    }
  }

  return { references, error, load }
}
