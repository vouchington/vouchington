'use client'

import { ChevronDown } from 'lucide-react'
import { useHackerNewsConfig } from './hacker-news-config-context'
import { HackerNewsReferenceItems } from './hacker-news-reference-items'
import { useHackerNewsReferenceCounts } from './use-hacker-news-reference-counts'
import { useHackerNewsReferences } from './use-hacker-news-references'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { formatNumber } from '@ts-shared/utils/format'
import type { HackerNewsReferenceDetail } from '@/types/hacker-news'

/**
 * Compact dropdown of the stored Hacker News stories and comments for an RSS item, shown in the
 * item's metadata row on cards, in full articles and in the modal. Lists carry only the counts, so
 * the entries load when the menu opens. Renders nothing (no reserved space) without references.
 */
export function HackerNewsReferencesMenu({
  itemId,
  references,
}: {
  itemId: string
  references?: HackerNewsReferenceDetail
}) {
  const { references_visible } = useHackerNewsConfig()
  const listCounts = useHackerNewsReferenceCounts(itemId)
  const counts = references ?? listCounts
  if (!references_visible || !counts || (counts.story_count === 0 && counts.comment_count === 0)) {
    return null
  }
  return (
    <ReferencesMenu
      itemId={itemId}
      counts={counts}
      initialReferences={references}
    />
  )
}

/** Apart from the check above, so an item without references never waits for translations. */
function ReferencesMenu({
  itemId,
  counts,
  initialReferences,
}: {
  itemId: string
  counts: Pick<HackerNewsReferenceDetail, 'story_count' | 'comment_count'>
  initialReferences?: HackerNewsReferenceDetail
}) {
  const t = useTranslations()
  const uiLocale = useUiLocale()
  const { references, error, load } = useHackerNewsReferences(itemId, initialReferences)
  const triggerLabel =
    counts.story_count > 0
      ? t('shared.hackerNews.seenOnCount', { count: formatNumber(counts.story_count, uiLocale) })
      : t('shared.hackerNews.mentionedOnCount', {
          count: formatNumber(counts.comment_count, uiLocale),
        })
  return (
    <DropdownMenu onOpenChange={open => open && load()}>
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
        {references ? (
          <HackerNewsReferenceItems
            itemId={itemId}
            references={references}
          />
        ) : (
          <p
            role={error ? 'alert' : 'status'}
            className={`px-2 py-1.5 text-sm ${error ? 'text-destructive' : 'text-muted-foreground'}`}
          >
            {error ?? t('extracted.shared.paginatedListFooter.loading_ba3bbbe1')}
          </p>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
