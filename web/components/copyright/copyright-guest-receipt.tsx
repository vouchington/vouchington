'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from '@/lib/i18n/use-translations'
import Link from 'next/link'

/**
 * What a signed-out filer sees after submitting. The case list and case pages require sign-in, so
 * this panel says exactly what the filer can rely on to follow the case instead of linking there.
 */
export function CopyrightGuestReceipt({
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
  const filingPath = `/copyright/notices/${noticeId}/guest`
  return (
    <section
      data-pw='copyright-guest-receipt'
      aria-labelledby='copyright-guest-receipt-heading'
      className='space-y-4'
    >
      <h2
        id='copyright-guest-receipt-heading'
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
        {t('extracted.actions.keepItItIdentifiesYourCase_e7862514')}
      </p>
      {duplicate ? (
        <p>{t('extracted.actions.weAlreadyHadThisNoticeSo_06005309')}</p>
      ) : (
        <p>{t('extracted.actions.weWillEmailAReceiptWith_947102b4', { email })}</p>
      )}
      <h3 className='text-lg font-medium'>
        {t('extracted.actions.howYourCaseIsTracked_9da17a55')}
      </h3>
      <ul className='list-disc space-y-2 pl-5 text-sm'>
        <li>{t('extracted.actions.aModeratorReviewsEveryNoticeBefore_a5ee3506')}</li>
        <li>{t('extracted.actions.youFiledWithoutSigningInSo_48a97e25')}</li>
        <li>
          {t('extracted.actions.ifVouchaSendsYouAnAccess_aef4cedb')}{' '}
          <Link
            className='underline'
            href={filingPath}
          >
            {filingPath}
          </Link>{' '}
          {t('extracted.actions.toCorrectYourNoticeWithdrawIt_6b53191d')}
        </li>
      </ul>
      <p className='text-sm'>
        <Link
          className='underline'
          href='/copyright'
        >
          {t('extracted.actions.backToTheCopyrightPolicy_4813eb0c')}
        </Link>
      </p>
    </section>
  )
}
