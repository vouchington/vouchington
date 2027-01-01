'use client'

import { recordFilter } from '@/lib/api/client/reader-interaction'
import { LinkTab, LinkTabs } from '@/components/shared/link-tabs'
import { useTranslations } from '@/lib/i18n/use-translations'
import { getFeedSubFilters, type FeedCategory } from '@/lib/feed-route-configs'

/** Every way to split one feed, visible at once. */
export function FeedSubFilterTabs({
  category,
  activeFilterPath,
}: {
  category: FeedCategory
  activeFilterPath: string
}) {
  const t = useTranslations()
  return (
    <LinkTabs label={t('extracted.feed.feedSubFilterTabs.feedFilters_57702fa5')}>
      {getFeedSubFilters(category).map(config => {
        const active = config.path === activeFilterPath
        return (
          <LinkTab
            key={config.path}
            href={config.path}
            active={active}
            onNavigate={() => {
              if (!active)
                recordFilter(
                  category === 'podcasts' ? 'podcast-episodes' : category,
                  'feed_type',
                  config.feedType,
                )
            }}
            data-pw='feed-sub-filter-tab'
          >
            {t(config.label)}
          </LinkTab>
        )
      })}
      {category === 'news' && (
        <LinkTab
          href='/feed/news/lists'
          active={activeFilterPath === '/feed/news/lists'}
          data-pw='followed-lists-tab'
        >
          {t('shared.commandSearch.groups.lists')}
        </LinkTab>
      )}
    </LinkTabs>
  )
}
