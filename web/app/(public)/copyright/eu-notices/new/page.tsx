import type { Metadata } from 'next'
import { getTranslations } from '@/lib/i18n/get-translations'
import { createTranslatedPageMetadata } from '@/lib/seo/translated-page-metadata'
import { notFound } from 'next/navigation'
import { CopyrightEuNoticeForm } from '@/components/copyright/copyright-eu-notice-form'
import { getCopyrightJurisdictionAvailabilityServer } from '@/lib/api/server/copyright-notices'
import { AdminPageHeader } from '@/components/admin/admin-page-header'
import { CopyrightBreadcrumbs } from '@/components/copyright/copyright-breadcrumbs'

export const dynamic = 'force-dynamic'
export function generateMetadata(): Promise<Metadata> {
  return createTranslatedPageMetadata({
    titleKey: 'shared.pages.titles.copyrightEuNotice',
    path: '/copyright/eu-notices/new',
  })
}

export default async function NewCopyrightEuNoticePage() {
  let available = false
  try {
    available = (await getCopyrightJurisdictionAvailabilityServer())
      .copyright_jurisdiction_availability.eu_dsa
  } catch {
    // An unavailable read never exposes the filing form.
  }
  if (!available) notFound()
  const t = await getTranslations()
  return (
    <div className='max-w-2xl space-y-5'>
      <CopyrightBreadcrumbs title={t('shared.pages.titles.copyrightEuNotice')} />
      <AdminPageHeader title={t('shared.pages.titles.copyrightEuNotice')} />
      <p className='text-muted-foreground'>{t('shared.pages.copyright.euIntro')}</p>
      <CopyrightEuNoticeForm />
    </div>
  )
}
