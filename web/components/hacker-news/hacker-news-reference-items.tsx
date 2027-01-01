'use client'

import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import { ExternalLink } from '@/components/ui/external-link'
import { hackerNewsLink } from '@/lib/api/client/reader-click'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { formatNumber, formatUtcDate } from '@ts-shared/utils/format'
import type { HackerNewsReferenceDetail } from '@/types/hacker-news'

/** The stories and comments listed inside `HackerNewsReferencesMenu`. */
export function HackerNewsReferenceItems({
  itemId,
  references,
}: {
  itemId: string
  references: HackerNewsReferenceDetail
}) {
  const t = useTranslations()
  const uiLocale = useUiLocale()
  return (
    <>
      {references.stories.length > 0 && (
        <>
          <DropdownMenuLabel>{t('shared.hackerNews.seenOnHeading')}</DropdownMenuLabel>
          {references.stories.map(story => (
            <DropdownMenuItem
              key={story.hacker_news_item_id}
              asChild
            >
              <ExternalLink
                {...hackerNewsLink('rss_feed_item', itemId, story.hacker_news_item_id)}
                rel='nofollow noopener noreferrer'
                target='_blank'
                className='flex-col items-start gap-0'
                data-pw='hacker-news-story-link'
              >
                <span className='font-medium'>
                  {t('shared.hackerNews.storySummary', {
                    points: formatNumber(story.points, uiLocale),
                    comments: formatNumber(story.reply_count, uiLocale),
                  })}
                </span>
                <time
                  dateTime={story.posted_at}
                  className='text-xs text-muted-foreground'
                >
                  {formatUtcDate(story.posted_at, uiLocale)}
                </time>
              </ExternalLink>
            </DropdownMenuItem>
          ))}
        </>
      )}
      {references.stories.length > 0 && references.comments.length > 0 && <DropdownMenuSeparator />}
      {references.comments.length > 0 && (
        <>
          <DropdownMenuLabel>{t('shared.hackerNews.mentionedOnHeading')}</DropdownMenuLabel>
          {references.comments.map(comment => (
            <DropdownMenuItem
              key={comment.hacker_news_item_id}
              asChild
            >
              <ExternalLink
                {...hackerNewsLink('rss_feed_item', itemId, comment.hacker_news_item_id)}
                rel='nofollow noopener noreferrer'
                target='_blank'
                data-pw='hacker-news-comment-link'
              >
                {t('shared.hackerNews.commentOn', {
                  date: formatUtcDate(comment.posted_at, uiLocale),
                })}
              </ExternalLink>
            </DropdownMenuItem>
          ))}
        </>
      )}
    </>
  )
}
