import type { Metadata } from 'next'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { getTranslations } from '@/lib/i18n/get-translations'
import { getPosterResponseNotice } from '@/lib/copyright/participant-notice-access'
import { CopyrightAppealForm } from '@/components/copyright/copyright-appeal-form'
import { notFound } from 'next/navigation'
import { AdminPageHeader } from '@/components/admin/admin-page-header'
export const dynamic = 'force-dynamic'

// A viewer who gets a 404 must not see this page's title.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>
}): Promise<Metadata> {
  const { id } = await params
  if (!(await getPosterResponseNotice(id))) return {}
  const t = await getTranslations()
  return createNoIndexMetadata(t('copyright.pageTitle.appeal'))
}
export default async function CopyrightAppealPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const notice = await getPosterResponseNotice(id)
  if (!notice) notFound()
  return (
    <div className='max-w-2xl space-y-4'>
      <AdminPageHeader title='Appeal copyright action' />
      <CopyrightAppealForm
        noticeId={id}
        targetIds={notice.respondable_target_ids}
      />
    </div>
  )
}
