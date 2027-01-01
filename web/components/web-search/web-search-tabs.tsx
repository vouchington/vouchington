'use client'

import Link from 'next/link'
import type { MessageKey } from '@ts-shared/ui-messages'
import { EntityMenubarNav } from '@/components/shared/entity-menubar-nav'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { WebSearchScope } from '@/types/api-responses'
import { webSearchHref } from './web-search-href'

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
  query: string
}

export function WebSearchTabs({ scope, query }: WebSearchTabsProps) {
  const t = useTranslations()

  return (
    <EntityMenubarNav
      ariaLabel={t('shared.webSearch.tabs.label')}
      items={TABS.map(tab => ({
        key: tab.scope,
        active: tab.scope === scope,
        content: (
          <Link
            href={webSearchHref(tab.scope, query)}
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
  )
}
