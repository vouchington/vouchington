'use client'

import { recordFilter } from '@/lib/api/client/reader-interaction'
import { useRouter } from 'next/navigation'
import { ListFilters } from '@/components/shared/list-filters'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { FILTER_CONTROL_HEIGHT } from '@/components/shared/filter-control-height'
import { cn } from '@/lib/utils'
import { PUBLISHER_TYPES } from '@/lib/publisher-types'
import { useTranslations } from '@/lib/i18n/use-translations'

interface SourcesFilterFormProps {
  defaultPublisherType?: string
}

const ALL_PUBLISHER_TYPES = '__all__'

export function SourcesFilterForm({ defaultPublisherType }: SourcesFilterFormProps) {
  const t = useTranslations()
  const { push } = useRouter()
  const sourcesSortOptions = [
    { label: t('extracted.topics.sourcesFilterForm.new_18fdd549'), value: 'new' },
  ]

  const currentPublisherType = defaultPublisherType || ALL_PUBLISHER_TYPES
  function handlePublisherTypeChange(value: string) {
    const params = new URLSearchParams(window.location.search)
    if (value && value !== ALL_PUBLISHER_TYPES) params.set('publisher_type', value)
    else params.delete('publisher_type')
    params.delete('after')
    if (value !== currentPublisherType) recordFilter('sources', 'publisher_type', value)
    push(`?${params.toString()}`, { scroll: false })
  }

  return (
    <ListFilters
      searchKind='sources'
      placeholder={t('extracted.topics.sourcesFilterForm.searchByTextOrTopic_a76eda0f')}
      searchLabel={t('extracted.topics.sourcesFilterForm.searchSources_cad97f05')}
      defaultSort='new'
      sortOptions={sourcesSortOptions}
      showSort={false}
      enableHashtagSearch
    >
      <Select
        value={currentPublisherType}
        onValueChange={handlePublisherTypeChange}
      >
        <SelectTrigger
          aria-label={t('extracted.topics.sourcesFilterForm.publisherType_91d08a68')}
          data-pw='sources-filter-publisher-type-trigger'
          className={cn('w-52', FILTER_CONTROL_HEIGHT)}
        >
          <SelectValue
            placeholder={t('extracted.topics.sourcesFilterForm.allPublisherTypes_22532c6a')}
          />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_PUBLISHER_TYPES}>
            {t('extracted.topics.sourcesFilterForm.allPublisherTypes_22532c6a')}
          </SelectItem>
          {PUBLISHER_TYPES.map(type => (
            <SelectItem
              key={type.slug}
              value={type.slug}
              // oxlint-disable-next-line no-mistakes/playwright-literals -- dynamic identifier from row data
              data-pw={`sources-filter-publisher-type-option-${type.slug}`}
            >
              {type.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </ListFilters>
  )
}
