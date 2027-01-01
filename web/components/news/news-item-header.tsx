'use client'

import { formatUtcDate } from '@ts-shared/utils/format'
import type { RssFeedItem } from '@/types/rss-feed-items'
import type { HackerNewsReferenceDetail } from '@/types/hacker-news'
import { HackerNewsReferencesMenu } from '@/components/hacker-news/hacker-news-references-menu'
import { TopicLabel } from '@/components/topics/topic-label'
import { CategoryChips } from '@/components/feed/category-chips'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'

interface NewsItemHeaderProps {
  item: Pick<RssFeedItem, 'id' | 'published_at' | 'rss_feed' | 'categories'>
  /** Already loaded Hacker News references. Without them the menu loads them when opened. */
  hackerNewsReferences?: HackerNewsReferenceDetail
}

export function NewsItemHeader({ item, hackerNewsReferences }: NewsItemHeaderProps) {
  const uiLocale = useUiLocale()
  const sourceName = item.rss_feed.title
  const publishedAt = formatUtcDate(item.published_at, uiLocale)
  const sourceTopic = item.rss_feed.topic

  return (
    <div
      data-pw='news-item-header'
      className='flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted-foreground'
    >
      <TopicLabel
        topic={sourceTopic}
        tab='latest'
        className='shrink-0 cursor-pointer hover:bg-accent'
        data-pw='source-badge-link'
      >
        {sourceName}
      </TopicLabel>
      <span className='shrink-0 whitespace-nowrap'>{publishedAt}</span>
      <HackerNewsReferencesMenu
        key={item.id}
        itemId={item.id}
        references={hackerNewsReferences}
      />
      <CategoryChips
        categories={item.categories}
        inline
        tab='news'
      />
    </div>
  )
}
