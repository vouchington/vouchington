'use client'

import { ListFilters } from '@/components/shared/list-filters'
import { useTranslations } from '@/lib/i18n/use-translations'

export function CommunityFilters() {
  const t = useTranslations()
  const sortOptions = [
    { label: t('extracted.communities.communityFilters.discovery'), value: 'discovery' },
    { label: t('extracted.communities.communityFilters.mostMembers_e7693c16'), value: 'members' },
    { label: t('extracted.communities.communityFilters.nameAZ_cc664106'), value: 'name' },
  ]
  return (
    <ListFilters
      searchKind='communities'
      placeholder={t('extracted.communities.communityFilters.searchByTextOrTopic_a76eda0f')}
      defaultSort='discovery'
      sortOptions={sortOptions}
      enableHashtagSearch
      searchLabel={t(
        'extracted.communities.communityFilters.searchCommunitiesByTextOrTopic_903c1b12',
      )}
    />
  )
}
