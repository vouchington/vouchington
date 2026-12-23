import type { Metadata } from 'next'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { getTranslations } from '@/lib/i18n/get-translations'
import { CopyrightGuestFilingForm } from '@/components/copyright/copyright-guest-filing-form'
import { AdminPageHeader } from '@/components/admin/admin-page-header'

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
  const { id } = await params
  return (
    <div className='max-w-2xl space-y-4'>
      <AdminPageHeader title='Copyright case filing' />
      <p className='text-muted-foreground'>
        Use the access token from Vouchington for this case. A correction does not change the
        original receipt time.
      </p>
      <CopyrightGuestFilingForm noticeId={id} />
    </div>
  )
}
