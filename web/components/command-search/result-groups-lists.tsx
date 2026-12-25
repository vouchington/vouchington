'use client'

import { CommandGroup } from '@/components/ui/command'
import { useTranslations } from '@/lib/i18n/use-translations'
import { listHref } from '@/lib/links/list-hrefs'
import type { SearchResults, SearchTab } from '../command-search-data'
import { CommandLinkItem } from './command-link-item'

interface ListResultsProps {
  activeTab: SearchTab
  onOpenChange: (open: boolean) => void
  pushRoute: (href: string) => void
  results: SearchResults
}

export function ListResults({ activeTab, onOpenChange, pushRoute, results }: ListResultsProps) {
  const t = useTranslations()
  if (results.lists.length === 0 || (activeTab !== 'all' && activeTab !== 'lists')) return null
  return (
    <CommandGroup
      heading={t('shared.commandSearch.groups.lists')}
      data-pw='search-group-lists'
    >
      {results.lists.map(list => (
        <CommandLinkItem
          key={list.id}
          href={listHref(list)}
          external={false}
          label={{ kind: 'ui-text', text: list.name }}
          sublabel={t('shared.commandSearch.groups.list')}
          onOpenChange={onOpenChange}
          pushRoute={pushRoute}
        />
      ))}
    </CommandGroup>
  )
}
