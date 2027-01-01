'use client'

import { useContext } from 'react'
import { NewsItemCard, type NewsItemCardProps } from '@/components/feed/news-item-card'
import type { RssFeedItem } from '@/types/rss-feed-items'
import { InlineArticle } from './inline-article'
import { InlineReadingContext } from './inline-reading-context'

type ClusterArticleProps = Omit<NewsItemCardProps, 'item' | 'footer'> & {
  item: RssFeedItem
  footer: Extract<NewsItemCardProps['footer'], (...args: never[]) => unknown>
  /** Hidden in a closed list, so inline reading does not track it. */
  collapsed?: boolean
}

/** A story or single article of the grouped list: a card, or the full text in inline reading. */
export function ClusterArticle({ collapsed = false, ...props }: ClusterArticleProps) {
  const inline = useContext(InlineReadingContext)
  if (!inline) return <NewsItemCard {...props} />
  const { item, initialRead = false, footer } = props
  return (
    <InlineArticle
      {...props}
      initialRead={initialRead}
      marked={inline.marked.has(item.id)}
      observeEnd={inline.observeEnd}
      contentHtml={inline.contentHtml[item.id]}
      contentPending={collapsed || inline.pendingIds.has(item.id)}
      // The full text is already shown, so there is no Show more link to a modal.
      actions={readAction => footer('', readAction)}
    />
  )
}
