'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from '@/lib/i18n/use-translations'
import Link from 'next/link'

export function CopyrightEuGuestReceipt({
  noticeId,
  email,
  duplicate,
}: {
  noticeId: string
  email: string
  duplicate: boolean
}) {
  const t = useTranslations()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [])
  return (
    <section
      data-pw='copyright-eu-guest-receipt'
      aria-labelledby='copyright-eu-guest-receipt-heading'
      className='space-y-4'
    >
      <h2
        id='copyright-eu-guest-receipt-heading'
        ref={heading}
        tabIndex={-1}
        className='text-2xl font-semibold'
      >
        {duplicate
          ? t('extracted.actions.noticeAlreadyReceived_13dfbf30')
          : t('extracted.actions.noticeReceived_06fd1990')}
      </h2>
      <p>
        {t('extracted.actions.yourCaseIdIs_cb58288c')}{' '}
        <code className='rounded bg-muted px-1'>{noticeId}</code>.{' '}
        {t('extracted.actions.keepItForYourRecords_0398b829')}
      </p>
      {duplicate ? (
        <p>{t('extracted.actions.weAlreadyHadThisNoticeSo_06005309')}</p>
      ) : (
        <p>{t('extracted.actions.weWillEmailAReceiptWith_947102b4', { email })}</p>
      )}
      <p>{t('extracted.actions.aModeratorWillDecideWhatHappens_1397d851', { email })}</p>
      <p>{t('extracted.actions.ifYouWantToComplainAbout_3c550d2c')}</p>
      <Link
        className='underline'
        href='/copyright'
      >
        {t('extracted.actions.backToTheCopyrightPolicy_4813eb0c')}
      </Link>
    </section>
  )
}
