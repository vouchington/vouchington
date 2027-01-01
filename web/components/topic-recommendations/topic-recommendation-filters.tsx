'use client'

import { Suspense } from 'react'
import { useFilterForm } from '@/components/shared/filter-form-context'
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
import { useTranslations } from '@/lib/i18n/use-translations'

function TopicRecommendationFiltersContent() {
  const t = useTranslations()
  return (
    <ListFilters
      searchKind='topic-recommendations'
      defaultSort=''
      sortOptions={[]}
      showSort={false}
      placeholder={t(
        'extracted.topicRecommendations.topicRecommendationFilters.searchRecommendations_1bb02573',
      )}
      filters={[
        {
          param: 'status',
          label: t('extracted.topicRecommendations.topicRecommendationFilters.status_920e413c'),
          control: <StatusFilter />,
        },
      ]}
    />
  )
}

export function TopicRecommendationFilters() {
  return (
    <Suspense fallback={null}>
      <TopicRecommendationFiltersContent />
    </Suspense>
  )
}

function StatusFilter() {
  const t = useTranslations()
  const STATUS_OPTIONS = [
    {
      value: 'all',
      label: t('extracted.topicRecommendations.topicRecommendationFilters.all_a52ace42'),
    },
    {
      value: 'pending',
      label: t('extracted.topicRecommendations.topicRecommendationFilters.pending_331551b0'),
    },
    {
      value: 'approved',
      label: t('extracted.topicRecommendations.topicRecommendationFilters.approved_87b42e40'),
    },
    {
      value: 'rejected',
      label: t('extracted.topicRecommendations.topicRecommendationFilters.rejected_aea4a04a'),
    },
  ]
  const { params, update } = useFilterForm()
  const rawStatus = params.get('status') ?? 'all'
  const currentStatus = STATUS_OPTIONS.some(o => o.value === rawStatus) ? rawStatus : 'all'

  return (
    <Select
      value={currentStatus}
      onValueChange={value =>
        update(
          { status: value === 'all' ? undefined : value },
          value === currentStatus ? undefined : ['topic-recommendations', 'status', value],
        )
      }
    >
      <SelectTrigger
        aria-label={t('extracted.topicRecommendations.topicRecommendationFilters.status_920e413c')}
        className={cn('w-32 sm:w-36', FILTER_CONTROL_HEIGHT)}
        data-pw='topic-recommendation-status-filter'
      >
        <SelectValue
          placeholder={t(
            'extracted.topicRecommendations.topicRecommendationFilters.status_920e413c',
          )}
        />
      </SelectTrigger>
      <SelectContent>
        {STATUS_OPTIONS.map(option => (
          <SelectItem
            key={option.value}
            value={option.value}
            // oxlint-disable-next-line no-mistakes/playwright-literals -- dynamic identifier from options
            data-pw={`topic-recommendation-status-option-${option.value}`}
          >
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
