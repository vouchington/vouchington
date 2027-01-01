'use client'

import { recordFilter, recordSearch } from '@/lib/api/client/reader-interaction'
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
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

interface Props {
  defaultQuery?: string
  isAdmin?: boolean
  defaultBlocked?: string
  defaultCrawlable?: string
}

export function DomainsSearchForm({
  defaultQuery,
  isAdmin,
  defaultBlocked,
  defaultCrawlable,
}: Props) {
  const t = useTranslations()
  const router = useRouter()
  const queryRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState(defaultQuery ?? '')
  const [blocked, setBlocked] = useState(defaultBlocked ?? 'all')
  const [crawlable, setCrawlable] = useState(defaultCrawlable ?? 'all')
  const addressKey = JSON.stringify([defaultQuery, defaultBlocked, defaultCrawlable])
  const [shownAddressKey, setShownAddressKey] = useState(addressKey)
  // Back and Forward change the address while the form stays. A key on the form would drop the focus.
  if (shownAddressKey !== addressKey) {
    setShownAddressKey(addressKey)
    setQuery(defaultQuery ?? '')
    setBlocked(defaultBlocked ?? 'all')
    setCrawlable(defaultCrawlable ?? 'all')
  }

  function submit() {
    const params = new URLSearchParams(window.location.search)
    params.delete('q')
    if (query) params.set('query', query)
    else params.delete('query')
    if (isAdmin) {
      if (blocked !== 'all') params.set('blocked', blocked)
      else params.delete('blocked')
      if (crawlable !== 'all') params.set('crawlable', crawlable)
      else params.delete('crawlable')
    } else {
      params.delete('blocked')
      params.delete('crawlable')
    }
    params.delete('after')
    recordSearch('domains', query)
    if (isAdmin && blocked !== (defaultBlocked ?? 'all'))
      recordFilter('domains', 'blocked', blocked)
    if (isAdmin && crawlable !== (defaultCrawlable ?? 'all'))
      recordFilter('domains', 'crawlable', crawlable)
    router.push(`${window.location.pathname}?${params.toString()}`)
  }

  return (
    <form
      onSubmit={event => {
        event.preventDefault()
        submit()
      }}
      className='flex gap-2'
    >
      <SearchInput
        ref={queryRef}
        aria-label={t('extracted.domains.domainsSearchForm.searchDomains_df3b2794')}
        data-pw='domains-search-input'
        value={query}
        onChange={event => setQuery(event.target.value)}
        onClearValue={() => {
          setQuery('')
          // The clear button disappears with the text, so the focus goes back to the field.
          queryRef.current?.focus()
        }}
        placeholder={t('extracted.domains.domainsSearchForm.searchDomains_df3b2794')}
        className='min-w-0 flex-1'
      />
      <FilterControls
        filters={
          isAdmin
            ? [
                {
                  key: 'blocked',
                  active: blocked !== 'all',
                  control: (
                    <Select
                      value={blocked}
                      onValueChange={setBlocked}
                    >
                      <SelectTrigger
                        aria-label={t('extracted.domains.domainsSearchForm.blockedFilter_7f66e071')}
                        className={FILTER_CONTROL_HEIGHT}
                      >
                        <SelectValue
                          placeholder={t('extracted.domains.domainsSearchForm.allBlocked_8a7b119c')}
                        />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value='all'>
                          {t('extracted.domains.domainsSearchForm.allBlocked_8a7b119c')}
                        </SelectItem>
                        <SelectItem value='true'>
                          {t('extracted.domains.domainsSearchForm.blocked_18f2a094')}
                        </SelectItem>
                        <SelectItem value='false'>
                          {t('extracted.domains.domainsSearchForm.notBlocked_8625218c')}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  ),
                },
                {
                  key: 'crawlable',
                  active: crawlable !== 'all',
                  control: (
                    <Select
                      value={crawlable}
                      onValueChange={setCrawlable}
                    >
                      <SelectTrigger
                        aria-label={t(
                          'extracted.domains.domainsSearchForm.crawlableFilter_d309fd94',
                        )}
                        className={FILTER_CONTROL_HEIGHT}
                      >
                        <SelectValue
                          placeholder={t(
                            'extracted.domains.domainsSearchForm.allCrawlable_4467c377',
                          )}
                        />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value='all'>
                          {t('extracted.domains.domainsSearchForm.allCrawlable_4467c377')}
                        </SelectItem>
                        <SelectItem value='true'>
                          {t('extracted.domains.domainsSearchForm.crawlable_8e55a03f')}
                        </SelectItem>
                        <SelectItem value='false'>
                          {t('extracted.domains.domainsSearchForm.notCrawlable_7171ab3b')}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  ),
                },
              ]
            : []
        }
        onSubmit={submit}
      />
      <SearchSubmitButton
        label={t('extracted.domains.domainsSearchForm.search_49c266ba')}
        data-pw='domains-search-submit'
      />
    </form>
  )
}
