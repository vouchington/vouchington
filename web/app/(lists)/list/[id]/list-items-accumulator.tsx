'use client'

import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { ListItemRow } from '@/components/lists/list-item-row'
import { usePaginatedList } from '@/hooks/use-paginated-list'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { ListItem, ListItemsResponseBody } from '@/types/api-responses'

interface Props {
  activeTab: 'all' | 'reading' | 'watch' | 'listen'
  initialData: ListItemsResponseBody
  listId: string
  mediaType?: string
  unread: boolean
}

export function ListItemsAccumulator({ activeTab, initialData, listId, mediaType, unread }: Props) {
  const t = useTranslations()
  const emptyMessages = {
    all: t('extracted.id.page.thisListIsEmpty_7c8d9e0f'),
    reading: t('shared.feedEmpty.noArticles'),
    watch: t('shared.feedEmpty.noVideos'),
    listen: t('shared.feedEmpty.noEpisodes'),
  }
  const { pages, hasNextPage, endCursor, loadMore, loadingMore, fetchError, clearError, resetKey } =
    usePaginatedList(initialData, `/api/v1/lists/${listId}/items`, {
      media_type: mediaType,
      read: unread ? false : undefined,
    })
  const items = uniqueItems(
    pages.flatMap(page =>
      page.results.flatMap(result => {
        const item = page.list_items[result.id]
        return item ? [item] : []
      }),
    ),
  )

  return (
    <InfiniteScroll
      hasNextPage={hasNextPage}
      endCursor={endCursor}
      onLoadMore={loadMore}
      loadingMore={loadingMore}
      fetchError={fetchError}
      clearError={clearError}
      resetKey={resetKey}
      itemCount={items.length}
      emptyState={
        <p
          className='text-muted-foreground'
          data-pw='list-empty'
        >
          {emptyMessages[activeTab]}
        </p>
      }
    >
      <ul
        className='space-y-2'
        data-pw='list-items'
      >
        {items.map(item => (
          <li
            key={item.id}
            data-pw='list-item'
          >
            <ListItemRow item={item} />
          </li>
        ))}
      </ul>
    </InfiniteScroll>
  )
}

function uniqueItems(items: ListItem[]): ListItem[] {
  return [...new Map(items.map(item => [item.id, item])).values()]
}
