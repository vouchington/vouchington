import { Button } from '@/components/ui/button'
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
  onSearch,
}: {
  query: string
  mapping: TopHashtagMapping
  onQueryChange: (query: string) => void
  onSearch: (mapping?: TopHashtagMapping) => void
}) {
  const t = useTranslations()

  return (
    <div className='flex flex-col gap-2 sm:flex-row'>
      <form
        className='flex min-w-0 flex-1 gap-2'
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
        <SearchSubmitButton
          label={t('extracted.shared.listFilters.search_49c266ba')}
          data-pw='top-hashtags-search-submit'
        />
      </form>
      <div
        className='flex gap-2'
        data-pw='top-hashtags-mapping'
      >
        <Button
          data-pw='top-hashtag-filters-all'
          type='button'
          className={FILTER_CONTROL_HEIGHT}
          variant={mapping === 'all' ? 'default' : 'outline'}
          onClick={() => onSearch('all')}
        >
          {t('extracted.topicRecommendations.topHashtags.all_29d0b7c7')}
        </Button>
        <Button
          data-pw='top-hashtag-filters-linked'
          type='button'
          className={FILTER_CONTROL_HEIGHT}
          variant={mapping === 'linked' ? 'default' : 'outline'}
          onClick={() => onSearch('linked')}
        >
          {t('extracted.topicRecommendations.topHashtags.linked_bf62c230')}
        </Button>
        <Button
          data-pw='top-hashtag-filters-unlinked'
          type='button'
          className={FILTER_CONTROL_HEIGHT}
          variant={mapping === 'unlinked' ? 'default' : 'outline'}
          onClick={() => onSearch('unlinked')}
        >
          {t('extracted.topicRecommendations.topHashtags.unlinked_2ed77046')}
        </Button>
      </div>
    </div>
  )
}
