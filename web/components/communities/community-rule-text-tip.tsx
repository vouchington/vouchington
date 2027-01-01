'use client'

import { useTranslations } from '@/lib/i18n/use-translations'

/** Moderators expect a rule to cover close variants, but the model acts only on what it says. */
export function CommunityRuleTextTip({ id }: { id: string }) {
  const t = useTranslations()
  return (
    <p
      id={id}
      className='text-sm text-muted-foreground'
    >
      {t('moderation.ruleText.readLiterally')}
    </p>
  )
}
