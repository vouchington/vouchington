'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { EmptyState } from '@/components/shared/empty-state'
import { PaginatedListFooter } from '@/components/shared/paginated-list-footer'
import { ListItemRow } from '@/components/lists/list-item-row'
import { getPaginatedPage } from '@/lib/api/client'
import { useTranslations } from '@/lib/i18n/use-translations'
import { listHref } from '@/lib/links/entity-href'
import onError from '@/lib/on-error'
import type { ListsFeedResponseBody } from '@/types/api-responses'
import { loadVisibleFeed } from './load-visible-feed'

export function FollowedListsFeed({
  initialData,
  maxPages,
}: {
  initialData: ListsFeedResponseBody
  maxPages: number
}) {
  const t = useTranslations()
  const initial = { pages: [initialData], loadingMore: false, fetchError: null as Error | null }
  const [feed, setFeed] = useState(initial)
  if (feed.pages[0] !== initialData) setFeed(initial)
  const { pages, loadingMore, fetchError } = feed
  const active = useRef<ListsFeedResponseBody | null>(null)
  useLayoutEffect(() => {
    active.current = initialData
    return () => {
      active.current = null
    }
  }, [initialData])
  const lastPage = pages.at(-1)!
  const hasNextPage = lastPage.page_info.has_next_page
  const rows = [
    ...new Map(
      pages.flatMap(page =>
        page.results.flatMap(({ id }) => {
          const item = page.list_items[id]
          return item ? [[`${item.item_type}:${item.entity_id}`, item] as const] : []
        }),
      ),
    ).values(),
  ]
  const reachedEnd = pages.length > 1 && !hasNextPage && !fetchError
  const endMessage = (
    <div className='space-y-2'>
      <p>{t('shared.listEnd')}</p>
      <Link
        prefetch={false}
        href='/feed/news/lists'
      >
        {t('shared.commandSearch.groups.lists')}
      </Link>
    </div>
  )
  const loadMore = async () => {
    if (loadingMore || !lastPage.page_info.end_cursor) return
    setFeed({ pages, loadingMore: true, fetchError: null })
    try {
      const page = await loadVisibleFeed(
        after =>
          getPaginatedPage<ListsFeedResponseBody>('/api/v1/lists/feed', {
            after,
          }),
        lastPage.page_info.end_cursor,
        maxPages,
      )
      // A refresh may have replaced this reader's snapshot while the request ran.
      setFeed(current =>
        current.pages === pages ? { ...initial, pages: [...pages, page] } : current,
      )
    } catch (err) {
      if (active.current !== initialData) return
      onError(err, {
        fallback: t('extracted.shared.paginatedListFooter.failedToLoadMore_e1499d61'),
      })
      const failure = err instanceof Error ? err : new Error(String(err))
      setFeed(current =>
        current.pages === pages ? { pages, loadingMore: false, fetchError: failure } : current,
      )
    }
  }

  return (
    <div className='space-y-4'>
      {rows.length
        ? rows.map(item => (
            <div
              key={item.id}
              className='space-y-1'
            >
              <Link
                className='text-sm underline'
                href={listHref(item.list_id)}
              >
                {item.list_name}
              </Link>
              <Link
                className='block hover:underline'
                href={item.path}
              >
                <ListItemRow item={item} />
              </Link>
            </div>
          ))
        : !hasNextPage &&
          !reachedEnd && (
            <EmptyState
              icon='inbox'
              title={t('extracted.communities.communityListItemsList.noItemsYet_2e5bdbbd')}
              description={t(
                'extracted.communities.communityListItemsList.noItemsHaveBeenAddedTo_fe8e8105',
              )}
            />
          )}
      {reachedEnd && endMessage}
      <PaginatedListFooter
        fetchError={fetchError}
        canLoadMore={hasNextPage}
        loadingMore={loadingMore}
        clearError={() => setFeed({ ...feed, fetchError: null })}
        loadMore={loadMore}
        endLabel={t('shared.listEnd')}
      />
    </div>
  )
}
