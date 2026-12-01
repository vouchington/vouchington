import type { Metadata } from 'next'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { getTranslations } from '@/lib/i18n/get-translations'
import { CopyrightNoticeForm } from '@/components/copyright/copyright-notice-form'
import { AdminPageHeader } from '@/components/admin/admin-page-header'
export const dynamic = 'force-dynamic'
export const metadata: Metadata = createNoIndexMetadata('Copyright notice')
export default async function NewCopyrightNoticePage() {
  const t = await getTranslations()
  return (
    <div className='max-w-2xl space-y-5'>
      <AdminPageHeader title='Copyright notice' />
      <p className='text-muted-foreground'>{t('copyright.noticeForm.intro')}</p>
      <CopyrightNoticeForm />
    </div>
  )
}
