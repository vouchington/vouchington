import Link from 'next/link'
import { useTranslations } from '@/lib/i18n/use-translations'

/** Stands in for the US notice form while intake is off, so nobody fills in a filing that would 503. */
export function CopyrightNoticeClosed() {
  const t = useTranslations()
  return (
    <section
      data-pw='copyright-notice-closed'
      className='space-y-2 rounded-md border p-4'
    >
      <h2 className='text-lg font-semibold'>{t('copyright.noticeClosed.title')}</h2>
      <p>{t('copyright.noticeClosed.body')}</p>
      <p className='text-sm text-muted-foreground'>
        {t('copyright.noticeClosed.linkBefore')}{' '}
        <Link
          className='underline'
          href='/copyright/designated-agent'
        >
          {t('copyright.designatedAgentHint.unpublishedLink')}
        </Link>{' '}
        {t('copyright.designatedAgentHint.unpublishedAfter')}
      </p>
    </section>
  )
}
