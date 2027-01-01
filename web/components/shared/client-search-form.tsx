'use client'

import type { SearchKind } from '@ts-shared/utils/analytics-event'
import { recordSearch } from '@/lib/api/client/reader-interaction'
import { useId, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Label } from '@/components/ui/label'
import { SearchInput } from '@/components/shared/search-input'
import { cn } from '@/lib/utils'
import { getFormText } from '@/lib/form-data'
import { SearchSubmitButton } from './search-submit-button'
import { useTranslations } from '@/lib/i18n/use-translations'

interface ClientSearchFormProps {
  searchKind: SearchKind
  searchParamName: string
  defaultValue?: string
  placeholder: string
  label: string
  buttonLabel?: string
  className?: string
}

export function ClientSearchForm({
  searchKind,
  searchParamName,
  defaultValue,
  placeholder,
  label,
  buttonLabel,
  className,
}: ClientSearchFormProps) {
  const t = useTranslations()
  const resolvedButtonLabel = buttonLabel ?? t('extracted.shared.clientSearchForm.search_49c266ba')
  const inputId = useId()
  const router = useRouter()
  const [searchQuery, setSearchQuery] = useState(defaultValue ?? '')

  const [syncedDefaultValue, setSyncedDefaultValue] = useState(defaultValue)
  if (syncedDefaultValue !== defaultValue) {
    setSyncedDefaultValue(defaultValue)
    setSearchQuery(defaultValue ?? '')
  }

  return (
    <form
      onSubmit={event => {
        event.preventDefault()
        const formData = new FormData(event.currentTarget)
        const query = (getFormText(formData, searchParamName) ?? '').trim()
        recordSearch(searchKind, query)
        const params = new URLSearchParams(window.location.search)
        if (query) {
          params.set(searchParamName, query)
        } else {
          params.delete(searchParamName)
        }
        params.delete('after')
        const qs = params.toString()
        router.push(qs ? `${window.location.pathname}?${qs}` : window.location.pathname, {
          scroll: false,
        })
      }}
      className={cn('flex gap-2', className)}
    >
      <Label
        htmlFor={inputId}
        className='sr-only'
      >
        {label}
      </Label>
      <SearchInput
        id={inputId}
        name={searchParamName}
        placeholder={placeholder}
        value={searchQuery}
        onChange={event => setSearchQuery(event.target.value)}
        className='min-w-0 flex-1'
        aria-label={label}
        data-pw='client-search-input'
      />
      <SearchSubmitButton
        label={resolvedButtonLabel}
        data-pw='client-search-submit'
      />
    </form>
  )
}
