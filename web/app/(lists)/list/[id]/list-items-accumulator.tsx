'use client'

import { MixedCardList } from '@/components/lists/mixed-card-list'
import { getPaginatedPage } from '@/lib/api/client'
import { useTranslations } from '@/lib/i18n/use-translations'
import { projectListItems, type ListCardsPage } from '@/lib/view-models/list-cards'
import type { ListItemsResponseBody } from '@/types/api-responses'

interface Props {
  activeTab: 'all' | 'reading' | 'watch' | 'listen'
  initialData: ListCardsPage
  listId: string
  listName: string
  inline: boolean
  limit: number
  mediaType?: string
  unread: boolean
  children: React.ReactNode
}

export function ListItemsAccumulator({
  activeTab,
  initialData,
  listId,
  listName,
  inline,
  limit,
  mediaType,
  unread,
  children,
}: Props) {
  const t = useTranslations()
  const emptyMessages = {
    all: t('extracted.id.page.thisListIsEmpty_7c8d9e0f'),
    reading: t('shared.feedEmpty.noArticles'),
    watch: t('shared.feedEmpty.noVideos'),
    listen: t('shared.feedEmpty.noEpisodes'),
  }
  return (
    <div data-pw='list-items'>
      <MixedCardList
        detail
        inline={inline}
        data={initialData}
        nextPageEndpoint={`/api/v1/lists/${listId}/items`}
        nextPageParams={{ media_type: mediaType, read: unread ? false : undefined, limit }}
        fetchPage={async (endpoint, params) =>
          projectListItems(
            await getPaginatedPage<ListItemsResponseBody>(endpoint, params),
            () => listName,
          )
        }
        emptyState={
          <p
            className='text-muted-foreground'
            data-pw='list-empty'
          >
            {emptyMessages[activeTab]}
          </p>
        }
      >
        {children}
      </MixedCardList>
    </div>
  )
}
