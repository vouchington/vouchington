'use client'

import { formatUtcDate } from '@ts-shared/utils/format'
import type { ReactNode } from 'react'
import type { RssFeedItem } from '@/types/rss-feed-items'
import { TopicLabel } from '@/components/topics/topic-label'
import { CategoryChips } from '@/components/feed/category-chips'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'

interface NewsItemHeaderProps {
  item: Pick<RssFeedItem, 'published_at' | 'rss_feed' | 'categories'>
  /** Rendered right after the date, e.g. the Hacker News references menu. */
  trailing?: ReactNode
  /** Wraps the source, date and tags instead of scrolling them, for views with room. */
  wrap?: boolean
}

export function NewsItemHeader({ item, trailing, wrap = false }: NewsItemHeaderProps) {
  const uiLocale = useUiLocale()
  const sourceName = item.rss_feed.title
  const publishedAt = formatUtcDate(item.published_at, uiLocale)
  const sourceTopic = item.rss_feed.topic

  return (
    <div
      data-pw='news-item-header'
      className={`flex min-w-0 items-center gap-2 text-xs text-muted-foreground ${wrap ? 'flex-wrap' : 'overflow-x-auto scrollbar-hide'}`}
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
      {trailing}
      <CategoryChips
        categories={item.categories}
        inline
        tab='news'
      />
    </div>
  )
}
