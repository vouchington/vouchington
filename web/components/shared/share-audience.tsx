'use client'

import { useOptionalAuth } from '@/lib/auth/context'
import { useTranslations } from '@/lib/i18n/use-translations'

export function ShareAudience() {
  const t = useTranslations()
  const audience = useOptionalAuth()?.currentUser?.shares_visibility ?? 'everyone'
  const labels = {
    everyone: t('extracted.my.audienceSelect.everyone_da2e5dc5'),
    users: t('extracted.my.audienceSelect.loggedInUsers_81dac12b'),
    followers: t('extracted.my.audienceSelect.followers_a145ab34'),
    mutual_followers: t('extracted.my.audienceSelect.mutualFollowers_d9be0db7'),
    nobody: t('extracted.my.audienceSelect.nobody_3fad99b5'),
  }
  return (
    <span className='text-xs text-muted-foreground'>
      {t('shared.profile.audience', { audience: labels[audience] })}
    </span>
  )
}
