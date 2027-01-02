'use client'

import { recordFilter } from '@/lib/api/client/reader-interaction'
import { usePathname } from 'next/navigation'
import { LinkTab, LinkTabs } from '@/components/shared/link-tabs'
import { useTranslations } from '@/lib/i18n/use-translations'

const TABS = [
  {
    labelKey: 'extracted.commandSearch.resultGroupsExtra.news_69752f23',
    hrefBase: '/my/news-items',
  },
  { labelKey: 'extracted.category.page.podcasts_e7f8091a', hrefBase: '/my/podcast-episodes' },
  { labelKey: 'extracted.intents.productMediaVideos.videos_c9a96394', hrefBase: '/my/videos' },
] as const

export function RssBookmarkTypeFilter({ listType }: { listType: 'saved' | 'hidden' | 'viewed' }) {
  const t = useTranslations()
  const pathname = usePathname()

  return (
    <LinkTabs
      label={t('extracted.id.page.contentType_6f51cb04')}
      data-pw='rss-bookmark-type-filter'
    >
      {TABS.map(tab => {
        const isActive = pathname.startsWith(tab.hrefBase)
        return (
          <LinkTab
            key={tab.hrefBase}
            href={`${tab.hrefBase}/${listType}`}
            active={isActive}
            onNavigate={() => {
              if (!isActive)
                recordFilter('bookmarks', 'media_type', tab.hrefBase.slice('/my/'.length))
            }}
            data-pw='rss-bookmark-type-filter-tab'
          >
            {t(tab.labelKey)}
          </LinkTab>
        )
      })}
    </LinkTabs>
  )
}
