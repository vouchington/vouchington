'use client'

import { recordFilter } from '@/lib/api/client/reader-interaction'
import Link from 'next/link'
import { entityMenubarTriggerClassName } from '@/components/shared/entity-menubar-classes'
import { useTranslations } from '@/lib/i18n/use-translations'
import { cn } from '@/lib/utils'
import { getFeedSubFilters, type FeedCategory } from '@/lib/feed-route-configs'

// A new route mounts its own row at scrollLeft 0. Reveal the current link on
// mount and resize without moving the document or overriding manual scrolling.
function revealActiveTab(link: HTMLAnchorElement | null) {
  const row = link?.parentElement
  if (!link || !row || typeof ResizeObserver === 'undefined') return
  const observer = new ResizeObserver(() => {
    const bounds = row.getBoundingClientRect()
    const tab = link.getBoundingClientRect()
    const left = bounds.left + row.clientLeft
    const right = left + row.clientWidth
    if (tab.right > right) row.scrollBy(Math.ceil(tab.right - right), 0)
    else if (tab.left < left) row.scrollBy(Math.floor(tab.left - left), 0)
  })
  observer.observe(row)
  return () => observer.disconnect()
}

/**
 * Every way to split one feed, visible at once. The row scrolls sideways on narrow screens.
 * Plain links in a `nav`, not a menubar: each one opens another page.
 */
export function FeedSubFilterTabs({
  category,
  activeFilterPath,
}: {
  category: FeedCategory
  activeFilterPath: string
}) {
  const t = useTranslations()
  return (
    <nav
      aria-label={t('extracted.feed.feedSubFilterTabs.feedFilters_57702fa5')}
      className='flex w-full gap-1 overflow-x-auto rounded-md border border-border/80 bg-background p-0.5 shadow-xs scrollbar-hide'
    >
      {getFeedSubFilters(category).map(config => {
        const active = config.path === activeFilterPath
        return (
          <Link
            key={config.path}
            ref={active ? revealActiveTab : undefined}
            href={config.path}
            onNavigate={() => {
              if (!active)
                recordFilter(
                  category === 'podcasts' ? 'podcast-episodes' : category,
                  'feed_type',
                  config.feedType,
                )
            }}
            prefetch={false}
            aria-current={active ? 'page' : undefined}
            data-active={active ? 'true' : 'false'}
            data-pw='feed-sub-filter-tab'
            className={cn(
              'inline-flex shrink-0 items-center',
              entityMenubarTriggerClassName,
              // Touch screens need a 44px target; the shared menubar height is 32px.
              'min-h-11 sm:min-h-8',
            )}
          >
            {t(config.label)}
          </Link>
        )
      })}
      {category === 'news' && (
        <Link
          href='/feed/news/lists'
          ref={activeFilterPath === '/feed/news/lists' ? revealActiveTab : undefined}
          prefetch={false}
          aria-current={activeFilterPath === '/feed/news/lists' ? 'page' : undefined}
          data-active={activeFilterPath === '/feed/news/lists' ? 'true' : 'false'}
          data-pw='followed-lists-tab'
          className={cn(
            'inline-flex shrink-0 items-center',
            entityMenubarTriggerClassName,
            'min-h-11 sm:min-h-8',
          )}
        >
          {t('shared.commandSearch.groups.lists')}
        </Link>
      )}
    </nav>
  )
}
