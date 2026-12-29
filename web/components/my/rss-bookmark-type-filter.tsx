'use client'

import { recordFilter } from '@/lib/api/client/reader-interaction'
import { usePathname } from 'next/navigation'
import Link from 'next/link'
import { ButtonGroup } from '@/components/ui/button-group'
import { Button } from '@/components/ui/button'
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
    <ButtonGroup data-pw='rss-bookmark-type-filter'>
      {TABS.map(tab => {
        const href = `${tab.hrefBase}/${listType}`
        const isActive = pathname.startsWith(tab.hrefBase)
        return (
          <Button
            data-pw='rss-bookmark-type-filter-tab'
            key={tab.hrefBase}
            variant={isActive ? 'default' : 'outline'}
            size='sm'
            asChild
          >
            <Link
              href={href}
              onNavigate={() => {
                if (!isActive)
                  recordFilter('bookmarks', 'media_type', tab.hrefBase.slice('/my/'.length))
              }}
              prefetch={false}
            >
              {t(tab.labelKey)}
            </Link>
          </Button>
        )
      })}
    </ButtonGroup>
  )
}
