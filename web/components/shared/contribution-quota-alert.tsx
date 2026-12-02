'use client'

import Link from 'next/link'
import type { ContributionQuotaError } from '@/lib/api/contribution-limit-message'
import { useTranslations } from '@/lib/i18n/use-translations'

export function ContributionQuotaAlert({
  quotaError,
  dataPw = 'contribution-quota-alert',
}: {
  quotaError: ContributionQuotaError
  dataPw?: string
}) {
  const t = useTranslations()
  return (
    <div
      role='alert'
      className='space-y-1 rounded-md bg-destructive/10 p-3 text-sm text-destructive'
      data-pw={dataPw}
    >
      <p>{quotaError.message}</p>
      {quotaError.canUpgrade && (
        <p className='text-foreground'>
          {t('shared.contributionUpgradeForHigherLimits')}{' '}
          <Link
            href='/plans'
            prefetch={false}
            className='font-medium underline underline-offset-4 hover:opacity-80'
            data-pw='contribution-quota-upgrade-link'
          >
            {t('extracted.posts.contributionGatedCta.viewPlans_a72e2bd3')}
          </Link>
        </p>
      )}
    </div>
  )
}
