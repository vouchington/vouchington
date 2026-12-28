'use client'

import Link from 'next/link'
import { ShieldAlert } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useTranslations } from '@/lib/i18n/use-translations'

/**
 * Shown on app-shell pages, not standalone landing pages (`/@username` and `/@username/<slug>`), to an administrator or moderator whose
 * session has no verified second factor.
 * The API withholds the role from that session, so staff pages would otherwise just turn them away.
 */
export function StaffMfaBanner({ required }: { required: boolean }) {
  const t = useTranslations()
  if (!required) return null

  return (
    <div data-pw='staff-mfa-banner'>
      <Alert className='rounded-none border-x-0 border-t-0'>
        <ShieldAlert className='h-4 w-4' />
        <AlertTitle>{t('shared.staffMfaBanner.title')}</AlertTitle>
        <AlertDescription className='flex flex-wrap items-center gap-x-1'>
          <span>{t('shared.staffMfaBanner.body')}</span>
          <Link
            href='/my/identity'
            className='font-medium underline'
            prefetch={false}
            data-pw='staff-mfa-banner-link'
          >
            {t('shared.staffMfaBanner.link')}
          </Link>
        </AlertDescription>
      </Alert>
    </div>
  )
}
