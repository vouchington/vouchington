'use client'

import type { ReactNode } from 'react'
import { useSearchParams } from 'next/navigation'
import { parseRssItemId, RSS_ITEM_PARAM } from '@/lib/rss-item-modal'
import { EmptyState } from '@/components/shared/empty-state'
import { MixedCardList } from '@/components/lists/mixed-card-list'
import { getPaginatedPage } from '@/lib/api/client'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { ListCardsPage } from '@/lib/view-models/list-cards'
import type { ListsFeedResponseBody } from '@/types/api-responses'
import { loadVisibleFeed } from './load-visible-feed'

export function FollowedListsFeed({
  initialData,
  maxPages,
  inline,
  limit,
  children,
}: {
  initialData: ListCardsPage
  maxPages: number
  inline: boolean
  limit: number
  children?: ReactNode
}) {
  const t = useTranslations()
  // The open article counts cursor requests itself, including pages containing only posts.
  // Leave the multi-page scan to the list's own Load more button.
  const article = parseRssItemId(useSearchParams()?.get(RSS_ITEM_PARAM))
  return (
    <MixedCardList
      inline={inline}
      data={initialData}
      manual
      nextPageEndpoint='/api/v1/lists/feed'
      nextPageParams={{ limit }}
      fetchPage={(endpoint, params) =>
        loadVisibleFeed(
          after => getPaginatedPage<ListsFeedResponseBody>(endpoint, { ...params, after }),
          typeof params.after === 'string' ? params.after : undefined,
          article ? 1 : maxPages,
        )
      }
      emptyState={
        <EmptyState
          icon='inbox'
          className='text-balance'
          title={t('extracted.communities.communityListItemsList.noItemsYet_2e5bdbbd')}
          description={t('shared.feedEmpty.followLists')}
        />
      }
    >
      {children}
    </MixedCardList>
  )
}
