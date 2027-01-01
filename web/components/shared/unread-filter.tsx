'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { useOptionalAuth } from '@/lib/auth/context'
import { useTranslations } from '@/lib/i18n/use-translations'
import { FilterCheckbox } from './filter-checkbox'

export function UnreadFilter() {
  return useOptionalAuth()?.isAuthenticated ? <UnreadFilterControl /> : null
}

function UnreadFilterControl() {
  const searchParams = useSearchParams()
  const { push } = useRouter()
  const t = useTranslations()

  return (
    <FilterCheckbox
      label={t('shared.readBookmark.unreadOnly')}
      checked={searchParams.get('unread') === '1'}
      onCheckedChange={checked => {
        const params = new URLSearchParams(searchParams)
        if (checked) params.set('unread', '1')
        else params.delete('unread')
        params.delete('after')
        const query = params.toString()
        const pathname = window.location.pathname
        push(query ? `${pathname}?${query}` : pathname, { scroll: false })
      }}
      data-pw='unread-filter'
    />
  )
}
