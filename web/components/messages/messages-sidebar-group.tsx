'use client'

import { useEffect, useEffectEvent, useState } from 'react'
import { usePathname } from 'next/navigation'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { useOptionalMessagesSidebar } from '@/lib/messages-sidebar-context'
import onError from '@/lib/on-error'
import { MessagesSidebarGroupView } from './messages-sidebar-group-view'
import { useTranslations } from '@/lib/i18n/use-translations'

const FIRST_PAGE_RETRY_DELAY_MS = 5000
const FIRST_PAGE_MAX_ATTEMPTS = 3

function scheduleFirstPageRetry(callback: () => void, attempt: number) {
  return setTimeout(callback, FIRST_PAGE_RETRY_DELAY_MS * attempt)
}

export function MessagesSidebarGroup() {
  const t = useTranslations()
  const pathname = usePathname()
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [fetchError, setFetchError] = useState<Error | null>(null)
  const messagesSidebar = useOptionalMessagesSidebar()
  const isLoaded = messagesSidebar?.isLoaded
  const loadPage = messagesSidebar?.loadPage

  const reportLoadError = useEffectEvent((err: unknown) => {
    onError(err, {
      fallback: t('extracted.messages.messagesSidebarGroup.failedToLoadMessages_eeaaa7b4'),
    })
  })

  useEffect(() => {
    if (isLoaded || !loadPage) return undefined
    const controller = new AbortController()
    let retryTimer: ReturnType<typeof setTimeout> | null = null

    const fetchFirstPage = (attempt: number): void => {
      loadPage(undefined, controller.signal).catch((err: unknown) => {
        if (!controller.signal.aborted) {
          if (attempt < FIRST_PAGE_MAX_ATTEMPTS) {
            retryTimer = scheduleFirstPageRetry(() => fetchFirstPage(attempt + 1), attempt)
          } else {
            reportLoadError(err)
          }
        }
      })
    }

    fetchFirstPage(1)

    return () => {
      controller.abort()
      if (retryTimer) clearTimeout(retryTimer)
    }
  }, [isLoaded, loadPage])

  if (!messagesSidebar) return null

  const { conversations, pageInfo, loadPage: loadMore } = messagesSidebar

  async function handleLoadMore() {
    if (isLoadingMore || !pageInfo?.end_cursor) return
    setIsLoadingMore(true)
    setFetchError(null)
    try {
      await loadMore(pageInfo.end_cursor)
    } catch (err) {
      setFetchError(err instanceof Error ? err : new Error(String(err)))
      onError(err, {
        fallback: t('extracted.messages.messagesSidebarGroup.failedToLoadMoreMessages_d37c5429'),
      })
    } finally {
      setIsLoadingMore(false)
    }
  }

  const canLoadMore = pageInfo?.has_next_page === true && pageInfo.end_cursor !== null

  return (
    <InfiniteScroll
      itemCount={conversations.length}
      hasNextPage={canLoadMore}
      endCursor={pageInfo?.end_cursor ?? null}
      onLoadMore={handleLoadMore}
      loadingMore={isLoadingMore}
      fetchError={fetchError}
      clearError={() => setFetchError(null)}
      resetKey={isLoaded}
    >
      <MessagesSidebarGroupView
        conversations={conversations}
        pathname={pathname}
      />
    </InfiniteScroll>
  )
}
