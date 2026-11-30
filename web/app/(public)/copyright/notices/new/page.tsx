import type { Metadata } from 'next'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { CopyrightNoticeForm } from '@/components/copyright/copyright-notice-form'
import { AdminPageHeader } from '@/components/admin/admin-page-header'
export const dynamic = 'force-dynamic'
export const metadata: Metadata = createNoIndexMetadata('Copyright notice')
export default async function NewCopyrightNoticePage() {
  return (
    <div className='max-w-2xl space-y-5'>
      <AdminPageHeader title='Copyright notice' />
      <p className='text-muted-foreground'>
        Use this form for a US copyright claim about an image hosted on Voucha.
      </p>
      <CopyrightNoticeForm />
    </div>
  )
}
