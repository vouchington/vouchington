'use client'

import { useSearchParams } from 'next/navigation'
import { useMemo, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error'
import { RSS_ITEM_PARAM } from '@/lib/rss-item-modal'

import { fetchRssFeedItem } from '@/lib/api/client/rss-feed-items'
import type { NewsCommunityDiscussionTarget } from '@/components/news/community-discussion-types'
import { SteppedRssArticle } from './stepped-rss-article'
import { Navigation } from './rss-item-navigation-context'
// Removing rss_item must unmount the local navigation state, even when Next
// reuses the cached route tree for a subsequent click on the same article.
export function RssItemRoute({ children }: { children: ReactNode }) {
  const params = useSearchParams()
  return params?.has(RSS_ITEM_PARAM) ? children : null
}

export function RssItemNavigation({
  children,
  closeUrl,
  communityDiscussionTarget,
}: {
  children: ReactNode
  closeUrl: string
  communityDiscussionTarget?: NewsCommunityDiscussionTarget
}) {
  const t = useTranslations()
  const [item, setItem] = useState<ReactNode>()
  const [error, setError] = useState<string>()
  const [closed, setClosed] = useState(false)
  const request = useRef<AbortController | null>(null)
  useEffect(() => {
    return () => {
      request.current?.abort()
    }
  }, [])

  const push = useCallback(
    (url: string) => {
      request.current?.abort()
      const id = new URL(url, window.location.href).searchParams.get(RSS_ITEM_PARAM)
      setError(undefined)
      if (!id) {
        setClosed(true)
        window.history.replaceState(null, '', url)
        return
      }

      const controller = new AbortController()
      request.current = controller
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)])
      async function navigate(itemId: string) {
        try {
          const response = await fetchRssFeedItem(itemId, signal)
          signal.throwIfAborted()
          window.history.replaceState(null, '', url)
          setItem(
            <SteppedRssArticle
              response={response}
              closeUrl={closeUrl}
              communityDiscussionTarget={communityDiscussionTarget}
            />,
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
        }
      }
      void navigate(id)
    },
    [closeUrl, communityDiscussionTarget, t],
  )

  const value = useMemo(() => ({ push, error }), [push, error])
  if (closed) return null
  return <Navigation value={value}>{item ?? children}</Navigation>
}
