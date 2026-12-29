'use client'

import { recordModal } from '@/lib/api/client/reader-interaction'
import dynamic from 'next/dynamic'
import { useSearchParams } from 'next/navigation'
import { useMemo, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error'
import { RSS_ITEM_PARAM } from '@/lib/rss-item-modal'

import { fetchRssFeedItem } from '@/lib/api/client/rss-feed-items'
import type { NewsCommunityDiscussionTarget } from '@/components/news/community-discussion-types'
import type { RssFeedItemResponseBody } from '@/types/api-responses'
import { Navigation } from './rss-item-navigation-context'

// Keep SSR enabled so an open dialog can preload the renderer with its first article.
// ast-grep-ignore: no-dynamic-server-components -- stepped-rss-article declares use client
const RssArticle = dynamic(() => import('./stepped-rss-article').then(module => module.RssArticle))

// Removing rss_item must unmount the local navigation state, even when Next
// reuses the cached route tree for a subsequent click on the same article.
export function RssItemRoute({ children }: { children: ReactNode }) {
  const params = useSearchParams()
  return params?.has(RSS_ITEM_PARAM) ? children : null
}

// Mounted after the article so its controls and window listeners are ready first.
function ArticleAddress({ url }: { url: string }) {
  useEffect(() => {
    window.history.replaceState(null, '', url)
  }, [url])
  return null
}

export function RssItemNavigation({
  children,
  initialResponse,
  closeUrl,
  communityDiscussionTarget,
}: {
  children: ReactNode
  initialResponse?: RssFeedItemResponseBody
  closeUrl: string
  communityDiscussionTarget?: NewsCommunityDiscussionTarget
}) {
  const t = useTranslations()
  const [item, setItem] = useState<{ response: RssFeedItemResponseBody; url: string }>()
  const [error, setError] = useState<string>()
  const [closed, setClosed] = useState(false)
  const request = useRef<AbortController | null>(null)
  useEffect(() => {
    return () => {
      request.current?.abort()
    }
  }, [])

  const currentId = (item?.response ?? initialResponse)?.rss_feed_item.id

  const push = useCallback(
    (url: string, method: 'button' | 'key' = 'button') => {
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
          setItem({ response, url })
          const nextId = response.rss_feed_item.id
          if (currentId && currentId !== nextId) {
            recordModal('close', currentId, method)
            recordModal('open', nextId, method)
          }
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
    [t, currentId],
  )

  const value = useMemo(() => ({ push, error }), [push, error])
  if (closed) return null
  const response = item?.response ?? initialResponse
  return (
    <Navigation value={value}>
      {response ? (
        <RssArticle
          response={response}
          closeUrl={closeUrl}
          communityDiscussionTarget={communityDiscussionTarget}
          initialFollowContext={item ? undefined : children}
        />
      ) : (
        children
      )}
      {item && <ArticleAddress url={item.url} />}
    </Navigation>
  )
}
