import type { ReactNode } from 'react'
import { EmptyState } from '@/components/shared/empty-state'
import { NewsItemCard } from '@/components/feed/news-item-card'
import { HackerNewsReferencesProvider } from '@/components/hacker-news/hacker-news-references-context'
import { RssItemNavProvider } from '@/lib/rss-item-nav-provider'
import type { RssFeedItem } from '@/types/rss-feed-items'
import type { HackerNewsReferenceCounts } from '@/types/hacker-news'
import type { UrlEmbed } from '@/types/api-responses/posts-topics-and-feeds'
import {
  RelationManagementAction,
  type RelationManagementActionConfig,
} from './relation-management-action'
import { RelationRow } from './relation-row'

export function UserRssFeedItemList({
  items,
  emptyTitle,
  emptyDescription,
  children,
  relationAction,
  onRemoved,
  thumbnailUrls,
  embeds,
  hackerNewsReferences,
}: {
  items: RssFeedItem[]
  emptyTitle: string
  emptyDescription: string
  /** Modal rendered inside the nav context so it can access orderedItemIds. */
  children?: ReactNode
  onRemoved?: (id: string) => void
  relationAction?: RelationManagementActionConfig
  thumbnailUrls?: Record<string, string>
  embeds?: Record<string, UrlEmbed>
  hackerNewsReferences?: Record<string, HackerNewsReferenceCounts>
}) {
  if (items.length === 0) {
    return (
      <EmptyState
        title={emptyTitle}
        description={emptyDescription}
        icon='inbox'
      />
    )
  }

  const orderedItemIds = items.map(item => item.id)

  return (
    <HackerNewsReferencesProvider references={hackerNewsReferences}>
      <RssItemNavProvider orderedItemIds={orderedItemIds}>
        <div className='space-y-4'>
          {items.map(item => (
            <RelationRow
              key={item.id}
              id={item.id}
              className='space-y-2'
            >
              <NewsItemCard
                item={item}
                thumbnailUrl={thumbnailUrls?.[item.id]}
                embed={embeds?.[item.id]}
              />
              {relationAction ? (
                <RelationManagementAction
                  entityId={item.id}
                  config={relationAction}
                  onRemoved={onRemoved}
                />
              ) : null}
            </RelationRow>
          ))}
        </div>
        {children}
      </RssItemNavProvider>
    </HackerNewsReferencesProvider>
  )
}
