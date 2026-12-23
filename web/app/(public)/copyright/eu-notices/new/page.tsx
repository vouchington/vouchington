import type { Metadata } from 'next'
import { getTranslations } from '@/lib/i18n/get-translations'
import { createPageMetadata } from '@/lib/seo/metadata'
import { notFound } from 'next/navigation'
import { CopyrightEuNoticeForm } from '@/components/copyright/copyright-eu-notice-form'
import { getCopyrightJurisdictionAvailabilityServer } from '@/lib/api/server/copyright-notices'
import { AdminPageHeader } from '@/components/admin/admin-page-header'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = createPageMetadata({
  title: 'EU copyright notice',
  path: '/copyright/eu-notices/new',
})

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
      <AdminPageHeader title='EU copyright notice' />
      <p className='text-muted-foreground'>{t('shared.pages.copyright.euIntro')}</p>
      <CopyrightEuNoticeForm />
    </div>
  )
}
