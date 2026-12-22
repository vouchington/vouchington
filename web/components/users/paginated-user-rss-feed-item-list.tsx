'use client'

import type { ReactNode } from 'react'
import { mergeRecords } from '@ts-shared/utils/collections'
import type { RssFeedItemsListResponseBody } from '@/types/api-responses'
import { RelationPages, type RelationListProps } from './relation-pages'
import { UserRssFeedItemList } from './user-rss-feed-item-list'

export function PaginatedUserRssFeedItemList({
  relationAction,
  children,
  ...props
}: RelationListProps<RssFeedItemsListResponseBody> & { children?: ReactNode }) {
  return (
    <RelationPages
      {...props}
      emptyIcon='inbox'
    >
      {(items, remove, pages) => (
        <UserRssFeedItemList
          items={items}
          onRemoved={remove}
          emptyTitle={props.emptyTitle}
          emptyDescription={props.emptyDescription}
          relationAction={relationAction}
          thumbnailUrls={mergeRecords(pages, page => page.rss_feed_item_thumbnail_url ?? {})}
          embeds={mergeRecords(pages, page => page.rss_feed_item_embeds ?? {})}
          hackerNewsReferences={mergeRecords(
            pages,
            page => page.rss_feed_item_hacker_news_references ?? {},
          )}
        >
          {children}
        </UserRssFeedItemList>
      )}
    </RelationPages>
  )
}
