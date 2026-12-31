'use client'

import { RelationPages } from '@/components/users/relation-pages'
import { RelationRow } from '@/components/users/relation-row'
import { CommunityListItemCard } from './community-list-item-card'
import type { CommunityListItemType } from '@/types/api-responses'
import type { CommunityListPageData } from '@/types/api-responses/community-list-pages'
import { useTranslations } from '@/lib/i18n/use-translations'

interface CommunityListItemsListProps {
  initialData: CommunityListPageData
  endpoint: string
  itemType: CommunityListItemType
  communitySlug: string
  canManage?: boolean
}

export function CommunityListItemsList({
  initialData,
  endpoint,
  itemType,
  communitySlug,
  canManage = false,
}: CommunityListItemsListProps) {
  const t = useTranslations()
  return (
    <RelationPages
      initialData={initialData}
      endpoint={endpoint}
      emptyIcon='inbox'
      emptyTitle={t('extracted.communities.communityListItemsList.noItemsYet_2e5bdbbd')}
      emptyDescription={t(
        'extracted.communities.communityListItemsList.noItemsHaveBeenAddedTo_fe8e8105',
      )}
    >
      {(rows, remove, pages) => {
        const data = mergePages(pages, rows)
        return (
          <div className='space-y-3'>
            {rows.map(({ id }) => {
              const item = data.community_list_items[id]
              return (
                item && (
                  <RelationRow
                    key={id}
                    id={id}
                  >
                    <CommunityListItemCard
                      item={item}
                      itemType={itemType}
                      data={data}
                      communitySlug={communitySlug}
                      canManage={canManage}
                      onRemoved={remove}
                    />
                  </RelationRow>
                )
              )
            })}
          </div>
        )
      }}
    </RelationPages>
  )
}

function mergePages(
  pages: CommunityListPageData[],
  results: CommunityListPageData['results'],
): CommunityListPageData {
  const last = pages.at(-1)!
  const merged: CommunityListPageData = {
    page_info: last.page_info,
    results,
    community_list_items: {},
    topics: {},
    topics_metrics: {},
    rss_feeds: {},
    posts: {},
    posts_metrics: {},
    url_hostnames: {},
    urls: {},
  }

  for (const page of pages) {
    Object.assign(merged.community_list_items, page.community_list_items)
    if (page.topics) Object.assign(merged.topics!, page.topics)
    if (page.topics_metrics) Object.assign(merged.topics_metrics!, page.topics_metrics)
    if (page.rss_feeds) Object.assign(merged.rss_feeds!, page.rss_feeds)
    if (page.posts) Object.assign(merged.posts!, page.posts)
    if (page.posts_metrics) Object.assign(merged.posts_metrics!, page.posts_metrics)
    if (page.url_hostnames) Object.assign(merged.url_hostnames!, page.url_hostnames)
    if (page.urls) Object.assign(merged.urls!, page.urls)
  }

  return merged
}
