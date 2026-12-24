'use client'

import { Button } from '@/components/ui/button'
import type { EmailAddress } from '@/types/user'
import { useTranslations } from '@/lib/i18n/use-translations'

interface EmailListProps {
  emails: EmailAddress[]
  loading: boolean
  onRemove: (emailAddress: string) => void
  onSetPrimary: (emailAddress: string) => void
}

export function EmailList({ emails, loading, onRemove, onSetPrimary }: EmailListProps) {
  const t = useTranslations()
  if (emails.length === 0) {
    return <p className='text-sm text-muted-foreground'>{t('shared.emailList.empty')}</p>
  }
  return (
    <ul className='space-y-2'>
      {emails.map(email => (
        <li
          key={email.email_address}
          data-focus-row={email.email_address}
          data-focus-return
          tabIndex={-1}
          className='flex flex-wrap items-center justify-between gap-2 rounded-md border p-4'
        >
          <div className='flex min-w-0 flex-wrap items-center gap-2'>
            <span className='min-w-0 text-sm wrap-anywhere'>{email.email_address}</span>
            {email.is_primary && (
              <span className='rounded bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary'>
                {t('extracted.emailManager.emailList.primary_efe10c80')}
              </span>
            )}
          </div>
          {!email.is_primary && (
            <div className='flex flex-wrap gap-2'>
              <Button
                data-pw='email-list-set-primary'
                variant='outline'
                size='sm'
                onClick={() => onSetPrimary(email.email_address)}
                disabled={loading}
              >
                {t('extracted.emailManager.emailList.setPrimary_2de22c7d')}
              </Button>
              <Button
                data-pw='email-list-remove'
                variant='outline'
                size='sm'
                onClick={() => onRemove(email.email_address)}
                disabled={loading}
              >
                {t('extracted.emailManager.emailList.remove_c3812fc4')}
              </Button>
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}
