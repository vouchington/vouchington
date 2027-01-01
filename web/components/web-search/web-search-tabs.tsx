'use client'

import { useRouter } from 'next/navigation'
import { ListFiltersSortSelect } from '@/components/shared/list-filters-sort-select'
import { SurpriseLink } from './surprise-link'
import Link from 'next/link'
import type { MessageKey } from '@ts-shared/ui-messages'
import { EntityMenubarNav } from '@/components/shared/entity-menubar-nav'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { WebSearchScope } from '@/types/api-responses'
import { webSearchHref, type SearchSort } from './web-search-href'

const TABS: { scope: WebSearchScope; label: MessageKey; dataPw: string }[] = [
  { scope: 'web', label: 'shared.webSearch.tabs.web', dataPw: 'web-search-tab-web' },
  {
    scope: 'community',
    label: 'shared.webSearch.tabs.community',
    dataPw: 'web-search-tab-community',
  },
  {
    scope: 'following',
    label: 'shared.webSearch.tabs.following',
    dataPw: 'web-search-tab-following',
  },
]

interface WebSearchTabsProps {
  scope: WebSearchScope
  sort?: SearchSort
  needsSignIn?: boolean
  query: string
}

export function WebSearchTabs({ scope, query, sort, needsSignIn }: WebSearchTabsProps) {
  const router = useRouter()
  const t = useTranslations()

  return (
    <div className='flex flex-wrap items-center gap-2'>
      <EntityMenubarNav
        className='w-auto max-w-full flex-wrap overflow-visible'
        ariaLabel={t('shared.webSearch.tabs.label')}
        items={TABS.map(tab => ({
          key: tab.scope,
          active: tab.scope === scope,
          content: (
            <Link
              href={webSearchHref(tab.scope, query, sort)}
              prefetch={false}
              scroll={false}
              aria-current={tab.scope === scope ? 'page' : undefined}
              // oxlint-disable-next-line no-mistakes/playwright-literals -- dynamic identifier from tab config
              data-pw={tab.dataPw}
            >
              {t(tab.label)}
            </Link>
          ),
        }))}
      />
      {(scope !== 'web' || query.length >= 3) && (
        <ListFiltersSortSelect
          value={sort ?? (scope === 'web' ? 'relevance' : 'recent')}
          options={
            scope === 'web'
              ? [
                  { value: 'relevance', label: t('shared.webSearch.sort.best') },
                  { value: 'trusted', label: t('shared.webSearch.sort.trusted') },
                ]
              : [
                  { value: 'recent', label: t('shared.webSearch.sort.recent') },
                  { value: 'most_vouched', label: t('shared.webSearch.sort.vouched') },
                ]
          }
          onValueChange={value =>
            router.push(webSearchHref(scope, query, value), { scroll: false })
          }
        />
      )}
      {scope !== 'web' && !needsSignIn && (
        <SurpriseLink
          key={scope + query}
          scope={scope}
          query={query}
          returnHref={webSearchHref(scope, query, sort)}
        />
      )}
    </div>
  )
}
