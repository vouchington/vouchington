'use client'

import { useTranslations } from '@/lib/i18n/use-translations'

/** Says what still has to be filled in before the notice can be submitted. */
export function CopyrightNoticeMissingHint({ missing }: { missing: string[] }) {
  const t = useTranslations()
  if (missing.length === 0) return null
  return (
    <p
      data-pw='copyright-notice-form-missing-hint'
      className='text-sm text-muted-foreground'
    >
      {t('copyright.noticeForm.toSubmit', { reasons: missing.join('; ') })}
    </p>
  )
}
