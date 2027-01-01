import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { FilterControls } from '@/components/shared/filter-controls'
import { FILTER_CONTROL_HEIGHT } from '@/components/shared/filter-control-height'
import { SearchInput } from '@/components/shared/search-input'
import { SearchSubmitButton } from '@/components/shared/search-submit-button'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { TopHashtagMapping } from '@/lib/api/client/topic-recommendations'
import { normalizeHashtagQuery } from '@ts-shared/utils'

export function TopHashtagFilters({
  query,
  mapping,
  onQueryChange,
  onMappingChange,
  onSearch,
}: {
  query: string
  mapping: TopHashtagMapping
  onQueryChange: (query: string) => void
  onMappingChange: (mapping: TopHashtagMapping) => void
  onSearch: () => void
}) {
  const t = useTranslations()
  const statusLabel = t('extracted.topicRecommendations.topicRecommendationFilters.status_920e413c')

  return (
    <form
      className='flex gap-2'
      onSubmit={event => {
        event.preventDefault()
        onSearch()
      }}
    >
      <SearchInput
        value={query}
        onChange={event => onQueryChange(normalizeHashtagQuery(event.target.value))}
        placeholder={t('extracted.topicRecommendations.topHashtags.searchHashtags_b0cf6180')}
        aria-label={t('extracted.topicRecommendations.topHashtags.searchHashtags_b0cf6180')}
        data-pw='top-hashtags-search'
        className='min-w-0 flex-1'
      />
      <FilterControls
        filters={[
          {
            key: 'mapping',
            label: statusLabel,
            active: mapping !== 'all',
            control: (
              <Select
                value={mapping}
                onValueChange={value => onMappingChange(value as TopHashtagMapping)}
              >
                <SelectTrigger
                  aria-label={statusLabel}
                  className={`w-32 sm:w-36 ${FILTER_CONTROL_HEIGHT}`}
                  data-pw='top-hashtags-mapping'
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem
                    value='all'
                    data-pw='top-hashtag-filters-all'
                  >
                    {t('extracted.topicRecommendations.topHashtags.all_29d0b7c7')}
                  </SelectItem>
                  <SelectItem
                    value='linked'
                    data-pw='top-hashtag-filters-linked'
                  >
                    {t('extracted.topicRecommendations.topHashtags.linked_bf62c230')}
                  </SelectItem>
                  <SelectItem
                    value='unlinked'
                    data-pw='top-hashtag-filters-unlinked'
                  >
                    {t('extracted.topicRecommendations.topHashtags.unlinked_2ed77046')}
                  </SelectItem>
                </SelectContent>
              </Select>
            ),
          },
        ]}
        onSubmit={onSearch}
      />
      <SearchSubmitButton
        label={t('extracted.shared.listFilters.search_49c266ba')}
        data-pw='top-hashtags-search-submit'
      />
    </form>
  )
}
