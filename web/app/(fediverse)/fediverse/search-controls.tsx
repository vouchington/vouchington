'use client'

import { FILTER_CONTROL_HEIGHT } from '@/components/shared/filter-control-height'
import { useFilterForm } from '@/components/shared/filter-form-context'
import { ListFilters } from '@/components/shared/list-filters'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useTranslations } from '@/lib/i18n/use-translations'
import { FEDIVERSE_PROVIDERS } from '@/types/fediverse-search'
import { FEDIVERSE_PROVIDER_LABELS } from './provider-labels'

const ALL_PROVIDERS = 'all'

export function FediverseFilters() {
  const t = useTranslations()
  return (
    <ListFilters
      searchKind='fediverse'
      searchLabel={t('shared.fediverseSearch.label')}
      placeholder={t('shared.fediverseSearch.placeholder')}
      defaultSort=''
      sortOptions={[]}
      showSort={false}
      filters={[
        {
          param: 'provider',
          label: t('extracted.communities.personalEvals.provider'),
          control: <ProviderFilter />,
        },
      ]}
    />
  )
}

function ProviderFilter() {
  const t = useTranslations()
  const { params, update } = useFilterForm()
  const requested = params.get('provider')
  const selected = FEDIVERSE_PROVIDERS.find(provider => provider === requested) ?? ALL_PROVIDERS
  return (
    <Select
      value={selected}
      onValueChange={provider =>
        update(
          { provider: provider === ALL_PROVIDERS ? undefined : provider },
          provider === selected ? undefined : ['fediverse', 'provider', provider],
        )
      }
    >
      <SelectTrigger
        aria-label={t('extracted.communities.personalEvals.provider')}
        className={`w-32 sm:w-36 ${FILTER_CONTROL_HEIGHT}`}
        data-pw='fediverse-provider-trigger'
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem
          value={ALL_PROVIDERS}
          data-pw='fediverse-provider-option-all'
        >
          {t('extracted.id.page.all_1d2e3f4a')}
        </SelectItem>
        {FEDIVERSE_PROVIDERS.map(provider => (
          <SelectItem
            key={provider}
            value={provider}
            // oxlint-disable-next-line no-mistakes/playwright-literals -- dynamic identifier from option code
            data-pw={`fediverse-provider-option-${provider}`}
          >
            {FEDIVERSE_PROVIDER_LABELS[provider]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
