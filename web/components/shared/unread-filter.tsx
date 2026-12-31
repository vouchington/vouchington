'use client'

import { useId } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { useOptionalAuth } from '@/lib/auth/context'
import { useTranslations } from '@/lib/i18n/use-translations'

export function UnreadFilter() {
  return useOptionalAuth()?.isAuthenticated ? <UnreadFilterControl /> : null
}

function UnreadFilterControl() {
  const id = useId()
  const searchParams = useSearchParams()
  const { push } = useRouter()
  const t = useTranslations()

  return (
    <div className='flex items-center gap-2'>
      <Checkbox
        id={id}
        checked={searchParams.get('unread') === '1'}
        onCheckedChange={checked => {
          const params = new URLSearchParams(searchParams)
          if (checked === true) params.set('unread', '1')
          else params.delete('unread')
          params.delete('after')
          const query = params.toString()
          const pathname = window.location.pathname
          push(query ? `${pathname}?${query}` : pathname, { scroll: false })
        }}
        data-pw='unread-filter'
      />
      <Label htmlFor={id}>{t('shared.readBookmark.unreadOnly')}</Label>
    </div>
  )
}
