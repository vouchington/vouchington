'use client'

import { ExternalLink } from '@/components/ui/external-link'
import { hackerNewsLink } from '@/lib/api/client/reader-click'
import { ChevronDown } from 'lucide-react'
import { useHackerNewsConfig } from './hacker-news-config-context'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { formatNumber, formatUtcDate } from '@ts-shared/utils/format'
import type { HackerNewsReferenceDetail } from '@/types/hacker-news'

/**
 * Compact dropdown of the stored Hacker News stories and comments for an RSS item, meant for the
 * item's metadata row. Renders nothing (no reserved space) when there is nothing to list.
 */
export function HackerNewsReferencesMenu({
  itemId,
  references,
}: {
  itemId: string
  references: HackerNewsReferenceDetail | undefined
}) {
  const { references_visible } = useHackerNewsConfig()
  const t = useTranslations()
  const uiLocale = useUiLocale()
  if (
    !references_visible ||
    !references ||
    (references.stories.length === 0 && references.comments.length === 0)
  ) {
    return null
  }
  const hasStories = references.stories.length > 0
  const triggerLabel = hasStories
    ? t('shared.hackerNews.seenOnCount', {
        count: formatNumber(references.story_count, uiLocale),
      })
    : t('shared.hackerNews.mentionedOnCount', {
        count: formatNumber(references.comment_count, uiLocale),
      })
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className='inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
        data-pw='hacker-news-references-menu-trigger'
      >
        {triggerLabel}
        <ChevronDown
          className='size-3'
          aria-hidden='true'
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align='start'
        className='max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto'
        data-pw='hacker-news-references-menu'
      >
        {hasStories && (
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
        {hasStories && references.comments.length > 0 && <DropdownMenuSeparator />}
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
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
