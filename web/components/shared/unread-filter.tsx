'use client'

import { useOptionalAuth } from '@/lib/auth/context'
import { useTranslations } from '@/lib/i18n/use-translations'
import { FilterCheckbox } from './filter-checkbox'
import { useFilterForm } from './filter-form-context'

export function UnreadFilter() {
  return useOptionalAuth()?.isAuthenticated ? <UnreadFilterControl /> : null
}

function UnreadFilterControl() {
  const { params, update } = useFilterForm()
  const t = useTranslations()

  return (
    <FilterCheckbox
      label={t('shared.readBookmark.unreadOnly')}
      checked={params.get('unread') === '1'}
      onCheckedChange={checked => update({ unread: checked ? '1' : undefined })}
      data-pw='unread-filter'
    />
  )
}
