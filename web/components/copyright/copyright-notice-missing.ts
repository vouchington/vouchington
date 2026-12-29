import type { useTranslations } from '@/lib/i18n/use-translations'

/** What the US notice still needs before it can be submitted. */
export function getMissingCopyrightNoticeReasons(
  t: ReturnType<typeof useTranslations>,
  {
    values,
    targetCount,
    hasToken,
  }: {
    values: { goodFaithBelief: boolean; authorityDeclaration: boolean }
    targetCount: number
    hasToken: boolean
  },
): string[] {
  return [
    targetCount === 0 && t('copyright.noticeForm.missingTarget'),
    !values.goodFaithBelief && t('copyright.noticeForm.missingGoodFaith'),
    !values.authorityDeclaration && t('copyright.noticeForm.missingAccuracy'),
    !hasToken && t('copyright.noticeForm.missingSecurity'),
  ].filter((reason): reason is string => reason !== false)
}
