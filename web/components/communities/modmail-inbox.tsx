'use client'

import { useEffect, useRef, useState } from 'react'
import { ModmailInboxRow } from './modmail-inbox-row'
import { Button } from '@/components/ui/button'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import {
  getModmailInboxClient,
  type ModmailInboxResponseBody,
  type ModmailThread,
} from '@/lib/api/client/modmail'
import onError from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'

interface Props {
  communitySlug: string
  initialData: ModmailInboxResponseBody | null
}

export function ModmailInbox({ communitySlug, initialData }: Props) {
  const t = useTranslations()
  const [threads, setThreads] = useState<ModmailThread[]>(initialData?.results ?? [])
  const [pageInfo, setPageInfo] = useState({
    hasMore: initialData?.page_info.has_next_page ?? false,
    endCursor: initialData?.page_info.end_cursor ?? null,
  })
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadError, setLoadError] = useState<Error | null>(
    initialData ? null : new Error('Server-rendered modmail inbox unavailable'),
  )
  const [hasLoadedFirstPage, setHasLoadedFirstPage] = useState(initialData !== null)
  const generationRef = useRef(0)
  const loadingMoreRef = useRef(false)
  const hasLoadedFirstPageRef = useRef(initialData !== null)

  useEffect(() => {
    generationRef.current += 1
    return () => {
      generationRef.current += 1
    }
  }, [communitySlug])

  async function handleLoadMore() {
    const cursor = pageInfo.endCursor
    if ((hasLoadedFirstPageRef.current && !cursor) || loadingMoreRef.current) return
    const generation = generationRef.current
    const isFirstPageRetry = !hasLoadedFirstPageRef.current
    loadingMoreRef.current = true
    setLoadingMore(true)
    if (!isFirstPageRetry) setLoadError(null)
    try {
      const res = cursor
        ? await getModmailInboxClient(communitySlug, { after: cursor })
        : await getModmailInboxClient(communitySlug)
      if (generation !== generationRef.current) return
      setThreads(prev => appendUniqueThreads(isFirstPageRetry ? [] : prev, res.results))
      hasLoadedFirstPageRef.current = true
      setHasLoadedFirstPage(true)
      setLoadError(null)
      setPageInfo({
        hasMore: res.page_info.has_next_page,
        endCursor: res.page_info.end_cursor,
      })
    } catch (err) {
      if (generation === generationRef.current) {
        setLoadError(err instanceof Error ? err : new Error(String(err)))
        onError(err, {
          fallback: isFirstPageRetry
            ? t('extracted.communities.modmailInbox.failedToLoadModmailInbox_b0fe8c15')
            : t('extracted.communities.modmailInbox.failedToLoadMoreThreads_c5092cf8'),
          tags: { action: 'modmail-inbox-more', communitySlug: communitySlug },
        })
      }
    } finally {
      if (generation === generationRef.current) {
        loadingMoreRef.current = false
        setLoadingMore(false)
      }
    }
  }

  return (
    <section
      className='space-y-3 rounded-md border bg-card text-card-foreground shadow-sm dark:shadow-none p-4'
      data-pw='modmail-inbox'
    >
      <h3 className='text-lg font-semibold'>
        {t('extracted.communities.modmailInbox.modmailInbox_f8406a58')}
      </h3>
      <InfiniteScroll
        hasNextPage={pageInfo.hasMore}
        endCursor={pageInfo.endCursor}
        onLoadMore={handleLoadMore}
        loadingMore={loadingMore}
        fetchError={hasLoadedFirstPage ? loadError : null}
        clearError={() => setLoadError(null)}
        resetKey={communitySlug}
        itemCount={threads.length}
        emptyState={
          hasLoadedFirstPage ? (
            <p className='text-sm text-muted-foreground'>
              {t('extracted.communities.modmailInbox.noModmailThreadsYet_2115a287')}
            </p>
          ) : undefined
        }
      >
        {threads.length > 0 ? (
          <div className='divide-y rounded-lg border bg-card'>
            {threads.map(thread => (
              <ModmailInboxRow
                key={thread.id}
                communitySlug={communitySlug}
                thread={thread}
              />
            ))}
          </div>
        ) : null}
      </InfiniteScroll>
      {!hasLoadedFirstPage && loadError ? (
        <div className='flex flex-col items-center gap-2 py-4'>
          <p className='text-sm text-destructive'>
            {t('extracted.communities.modmailInbox.failedToLoadModmailInbox_b0fe8c15')}
          </p>
          <Button
            variant='outline'
            size='sm'
            disabled={loadingMore}
            loading={loadingMore}
            onClick={() => {
              void handleLoadMore()
            }}
          >
            {t('extracted.shared.paginatedListFooter.retry_942087cc')}
          </Button>
        </div>
      ) : null}
    </section>
  )
}

function appendUniqueThreads(
  existing: ModmailThread[],
  incoming: ModmailThread[],
): ModmailThread[] {
  const seen = new Set(existing.map(thread => thread.id))
  const uniqueIncoming = incoming.filter(thread => {
    if (seen.has(thread.id)) return false
    seen.add(thread.id)
    return true
  })
  return [...existing, ...uniqueIncoming]
}
