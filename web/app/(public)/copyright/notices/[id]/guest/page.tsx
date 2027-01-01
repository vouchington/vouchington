import type { Metadata } from 'next'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { getTranslations } from '@/lib/i18n/get-translations'
import { CopyrightGuestFilingForm } from '@/components/copyright/copyright-guest-filing-form'
import { AdminPageHeader } from '@/components/admin/admin-page-header'
import { CopyrightBreadcrumbs } from '@/components/copyright/copyright-breadcrumbs'

export const dynamic = 'force-dynamic'
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations()
  return createNoIndexMetadata(t('copyright.pageTitle.guestFiling'))
}

export default async function CopyrightGuestFilingPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const [t, { id }] = await Promise.all([getTranslations(), params])
  return (
    <div className='max-w-2xl space-y-4'>
      <CopyrightBreadcrumbs title={t('copyright.pageTitle.guestFiling')} />
      <AdminPageHeader title='Copyright case filing' />
      <p className='text-muted-foreground'>{t('shared.pages.copyright.guestIntro')}</p>
      <CopyrightGuestFilingForm noticeId={id} />
    </div>
  )
}
