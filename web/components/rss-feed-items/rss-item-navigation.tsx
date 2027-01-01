'use client'

import { recordModal } from '@/lib/api/client/reader-interaction'
import dynamic from 'next/dynamic'
import { usePathname, useSearchParams } from 'next/navigation'
import {
  useMemo,
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error'
import { parseRssItemId, RSS_ITEM_PARAM } from '@/lib/rss-item-modal'
import { useRssItemNav } from '@/lib/rss-item-nav-context'

import { fetchRssFeedItem } from '@/lib/api/client/rss-feed-items'
import type { NewsCommunityDiscussionTarget } from '@/components/news/community-discussion-types'
import type { RssFeedItemResponseBody } from '@/types/api-responses'
import { Navigation } from './rss-item-navigation-context'
import { useArticlePreload } from './use-article-preload'

// Keep SSR enabled so an open dialog can preload the renderer with its first article.
// ast-grep-ignore: no-dynamic-server-components -- stepped-rss-article declares use client
const RssArticle = dynamic(() => import('./stepped-rss-article').then(module => module.RssArticle))

interface RssItemRouteProps {
  /** Follow context of `initialResponse`. */
  children?: ReactNode
  /** The article the server loaded for a page requested with one in its address. */
  initialResponse?: RssFeedItemResponseBody
  /** The requested article does not exist, so the page shows only the list. */
  missingId?: string
  communityDiscussionTarget?: NewsCommunityDiscussionTarget
}

// The address decides whether an article is open, so Back closes it and Forward opens it again.
export function RssItemRoute({ missingId, ...props }: RssItemRouteProps) {
  useArticlePreload()
  const params = useSearchParams()
  const pathname = usePathname()
  const itemId = parseRssItemId(params?.get(RSS_ITEM_PARAM))?.id
  if (!itemId || itemId === missingId) return null
  const listParams = new URLSearchParams(params?.toString())
  listParams.delete(RSS_ITEM_PARAM)
  const query = listParams.toString()
  return (
    <RssItemNavigation
      {...props}
      itemId={itemId}
      closeUrl={query ? `${pathname}?${query}` : (pathname ?? '')}
    />
  )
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
  itemId,
  initialResponse,
  closeUrl,
  communityDiscussionTarget,
}: Omit<RssItemRouteProps, 'missingId'> & { itemId: string; closeUrl: string }) {
  const t = useTranslations()
  const getArticle = useRssItemNav()?.getArticle
  // Set once the reader steps to another article. `url` is absent when the address is already right.
  const [item, setItem] = useState<{ response: RssFeedItemResponseBody; url?: string }>()
  const [error, setError] = useState<string>()
  const [closed, setClosed] = useState(false)
  const request = useRef<AbortController | null>(null)
  useEffect(() => {
    return () => {
      request.current?.abort()
    }
  }, [])

  const requested = initialResponse?.rss_feed_item.id === itemId ? initialResponse : undefined
  const listed = getArticle?.(itemId)
  // The server's copy has more detail, but only the list follows saves and read marks made since.
  const opened = requested && listed ? { ...requested, bookmarks: listed.bookmarks } : listed
  const response = item?.response ?? opened ?? requested
  const currentId = response?.rss_feed_item.id

  const close = useCallback((url: string) => {
    setClosed(true)
    window.history.replaceState(null, '', url)
  }, [])

  const push = useCallback(
    (url: string, method: 'button' | 'key' = 'button') => {
      request.current?.abort()
      const id = new URL(url, window.location.href).searchParams.get(RSS_ITEM_PARAM)
      setError(undefined)
      if (!id) {
        close(url)
        return
      }

      function show(next: RssFeedItemResponseBody) {
        setItem({ response: next, url })
        const nextId = next.rss_feed_item.id
        if (currentId && currentId !== nextId) {
          recordModal('close', currentId, method)
          recordModal('open', nextId, method)
        }
      }
      const loaded = getArticle?.(id)
      if (loaded) {
        show(loaded)
        return
      }

      const controller = new AbortController()
      request.current = controller
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)])
      async function navigate(nextItemId: string) {
        try {
          const fetched = await fetchRssFeedItem(nextItemId, signal)
          signal.throwIfAborted()
          show(fetched)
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
    [t, currentId, getArticle, close],
  )

  // Back or Forward can land on another article without going through `push`.
  const followAddress = useEffectEvent((id: string) => {
    if (id === currentId) return
    request.current?.abort()
    setError(undefined)
    setItem(undefined)
  })
  useEffect(() => {
    const listener = () => {
      const id = new URL(window.location.href).searchParams.get(RSS_ITEM_PARAM)
      if (id) followAddress(id)
    }
    window.addEventListener('popstate', listener)
    return () => window.removeEventListener('popstate', listener)
  }, [])

  // Forward can reopen an article that neither the server nor the list provided.
  const reportMissing = useEffectEvent((err: unknown) => {
    onError(err, {
      fallback: t('extracted.api.errorHelpers.anErrorOccurredPleaseTryAgain_9c170dda'),
    })
    close(closeUrl)
  })
  const isMissing = !response && !closed
  useEffect(() => {
    if (!isMissing) return
    const controller = new AbortController()
    fetchRssFeedItem(itemId, AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]))
      .then(fetched => {
        if (!controller.signal.aborted) setItem({ response: fetched })
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) reportMissing(err)
      })
    return () => controller.abort()
  }, [itemId, isMissing])

  const value = useMemo(() => ({ push, error }), [push, error])
  if (closed || !response) return null
  return (
    <Navigation value={value}>
      <RssArticle
        response={response}
        closeUrl={closeUrl}
        communityDiscussionTarget={communityDiscussionTarget}
        initialFollowContext={
          initialResponse?.rss_feed_item.id === currentId ? children : undefined
        }
      />
      {item?.url && <ArticleAddress url={item.url} />}
    </Navigation>
  )
}
