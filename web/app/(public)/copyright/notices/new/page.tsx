import type { Metadata } from 'next'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { getTranslations } from '@/lib/i18n/get-translations'
import { CopyrightNoticeForm } from '@/components/copyright/copyright-notice-form'
import { CopyrightNoticeClosed } from '@/components/copyright/copyright-notice-closed'
import { getCopyrightJurisdictionAvailabilityServer } from '@/lib/api/server/copyright-notices'
import { AdminPageHeader } from '@/components/admin/admin-page-header'
export const dynamic = 'force-dynamic'
export const metadata: Metadata = createNoIndexMetadata('Copyright notice')
export default async function NewCopyrightNoticePage() {
  // An unavailable read keeps the form; the API still refuses a filing while intake is off.
  const [t, intakeOpen] = await Promise.all([
    getTranslations(),
    getCopyrightJurisdictionAvailabilityServer()
      .then(result => result.copyright_jurisdiction_availability.us_dmca)
      .catch(() => true),
  ])
  return (
    <div className='max-w-2xl space-y-5'>
      <AdminPageHeader title='Copyright notice' />
      {intakeOpen ? (
        <>
          <p className='text-muted-foreground'>{t('copyright.noticeForm.intro')}</p>
          <CopyrightNoticeForm />
        </>
      ) : (
        <CopyrightNoticeClosed />
      )}
    </div>
  )
}
