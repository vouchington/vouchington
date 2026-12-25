'use client'

import { CommandGroup } from '@/components/ui/command'
import { useTranslations } from '@/lib/i18n/use-translations'
import { topicHref, userHref } from '@/lib/links/entity-href'
import { getRssFeedDisplayTitle } from '@/lib/topics/display-name'
import type { SearchResults, SearchTab } from '../command-search-data'
import { CommandLinkItem } from './command-link-item'

interface GroupProps {
  activeTab: SearchTab
  onOpenChange: (open: boolean) => void
  pushRoute: (href: string) => void
  results: SearchResults
}

export function PeopleResults({ activeTab, onOpenChange, pushRoute, results }: GroupProps) {
  const t = useTranslations()
  if (results.people.length === 0 || (activeTab !== 'all' && activeTab !== 'people')) return null
  return (
    <CommandGroup
      heading={t('shared.commandSearch.groups.people')}
      data-pw='search-group-people'
    >
      {results.people.map(person => (
        <CommandLinkItem
          key={person.id}
          href={userHref(person)}
          external={false}
          label={{ kind: 'ui-text', text: `@${person.username}` }}
          sublabel={t('shared.commandSearch.groups.person')}
          onOpenChange={onOpenChange}
          pushRoute={pushRoute}
        />
      ))}
    </CommandGroup>
  )
}

export function SourceResults({ activeTab, onOpenChange, pushRoute, results }: GroupProps) {
  const t = useTranslations()
  if (results.sources.length === 0 || (activeTab !== 'all' && activeTab !== 'sources')) return null
  return (
    <CommandGroup
      heading={t('shared.commandSearch.groups.sources')}
      data-pw='search-group-sources'
    >
      {results.sources.map(source => (
        <CommandLinkItem
          key={source.id}
          href={topicHref(source.topic, 'latest')}
          external={false}
          label={{ kind: 'ui-text', text: getRssFeedDisplayTitle(source, t) }}
          sublabel={t('shared.commandSearch.groups.source')}
          onOpenChange={onOpenChange}
          pushRoute={pushRoute}
        />
      ))}
    </CommandGroup>
  )
}
