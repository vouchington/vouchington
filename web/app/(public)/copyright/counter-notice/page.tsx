import type { Metadata } from 'next'
import { createPageMetadata } from '@/lib/seo/metadata'
import { getTranslations } from '@/lib/i18n/get-translations'
import Link from 'next/link'
import { AdminPageHeader } from '@/components/admin/admin-page-header'
import { CopyrightBreadcrumbs } from '@/components/copyright/copyright-breadcrumbs'
export const dynamic = 'force-dynamic'
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations()
  return createPageMetadata({
    title: t('copyright.pageTitle.counterNoticePolicy'),
    path: '/copyright/counter-notice',
  })
}
export default async function CounterNoticePage() {
  const t = await getTranslations()
  return (
    <div className='max-w-3xl space-y-4'>
      <CopyrightBreadcrumbs title={t('copyright.pageTitle.counterNoticePolicy')} />
      <AdminPageHeader title='Counter-notice and restoration' />
      <p>
        If your hosted material was removed by mistake or misidentification, you may submit a
        statutory counter-notice after the program is active. It requires your contact information,
        a good-faith statement under penalty of perjury, consent to federal jurisdiction, consent to
        service of process, and an electronic signature.
      </p>
      <p>
        After a valid counter-notice is forwarded, restoration follows the statutory timing unless a
        qualifying court or Copyright Claims Board notice prevents it. Read{' '}
        <Link
          className='underline'
          href='/article/copyright-complaints'
        >
          How copyright complaints work
        </Link>{' '}
        for the full timeline and your options.
      </p>
      <Link
        className='underline'
        href='/copyright'
      >
        Copyright policy
      </Link>
    </div>
  )
}
